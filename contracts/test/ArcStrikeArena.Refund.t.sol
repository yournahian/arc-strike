// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ArenaTestBase} from "./ArcStrikeArena.Base.t.sol";
import {ArcStrikeArena} from "../ArcStrikeArena.sol";

contract ArcStrikeArenaRefundTest is ArenaTestBase {
    // ---------------------------------------------------------------- leaderless season
    function test_Refund_LeaderlessSeasonReturnsEntryFees() public {
        uint256 a = _enter(alice);
        uint256 b = _play(bob, 0); // scored zero: still no leader
        _toSeasonEnd(BASE_SEASON);

        vm.expectEmit(true, true, true, true, address(arena));
        emit ArcStrikeArena.MatchRefunded(a, alice, BASE_SEASON, FEE);
        arena.refund(a); // anyone may trigger; recipient is the recorded player
        arena.refund(b);

        assertEq(usdc.balanceOf(alice), 10_000e6);
        assertEq(usdc.balanceOf(bob), 10_000e6);
        assertEq(arena.pot(BASE_SEASON), 0);
        (,,, bool refunded) = arena.matches(a);
        assertTrue(refunded);
        _assertSolvent();
        assertEq(usdc.balanceOf(address(arena)), 0);
    }

    function test_Refund_LeaderlessSponsorsGetFundsBack() public {
        _enter(alice);
        _sponsor(sponsorA, BASE_SEASON, 12e6);
        _sponsor(sponsorB, BASE_SEASON, 8e6);
        _toSeasonEnd(BASE_SEASON);

        vm.expectEmit(true, true, false, true, address(arena));
        emit ArcStrikeArena.SponsorRefunded(BASE_SEASON, sponsorA, 12e6);
        vm.prank(sponsorA);
        arena.refundSponsor(BASE_SEASON);
        vm.prank(sponsorB);
        arena.refundSponsor(BASE_SEASON);

        assertEq(usdc.balanceOf(sponsorA), 10_000e6);
        assertEq(usdc.balanceOf(sponsorB), 10_000e6);
        assertEq(arena.sponsoredPot(BASE_SEASON), 0);
        assertEq(arena.sponsorBalance(BASE_SEASON, sponsorA), 0);
        _assertSolvent();
        assertEq(usdc.balanceOf(address(arena)), FEE); // alice's entry still escrowed
    }

    function test_Refund_BeforeSeasonEndReverts() public {
        uint256 a = _enter(alice);
        _sponsor(sponsorA, BASE_SEASON, 1e6);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.SeasonNotEnded.selector, BASE_SEASON));
        arena.refund(a);
        vm.prank(sponsorA);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.SeasonNotEnded.selector, BASE_SEASON));
        arena.refundSponsor(BASE_SEASON);
    }

    function test_Refund_DoubleRefundReverts() public {
        uint256 a = _enter(alice);
        _sponsor(sponsorA, BASE_SEASON, 1e6);
        _toSeasonEnd(BASE_SEASON);
        arena.refund(a);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.MatchAlreadyRefunded.selector, a));
        arena.refund(a);

        vm.startPrank(sponsorA);
        arena.refundSponsor(BASE_SEASON);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.NoSponsorBalance.selector, BASE_SEASON));
        arena.refundSponsor(BASE_SEASON);
        vm.stopPrank();
    }

    function test_Refund_UnknownMatchAndNonSponsorRevert() public {
        _toSeasonEnd(BASE_SEASON);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.MatchNotFound.selector, uint256(9)));
        arena.refund(9);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.NoSponsorBalance.selector, BASE_SEASON));
        arena.refundSponsor(BASE_SEASON);
    }

    function test_Refund_FutureSponsoredSeasonWithoutEntrantsRefundsSponsor() public {
        uint256 future = BASE_SEASON + 3;
        _sponsor(sponsorA, future, 9e6);
        _toSeasonEnd(future);
        vm.prank(sponsorA);
        arena.refundSponsor(future);
        assertEq(usdc.balanceOf(sponsorA), 10_000e6);
        assertEq(usdc.balanceOf(address(arena)), 0);
    }

    // ---------------------------------------------------------------- season with a leader
    function test_Refund_LeaderSeasonBlocksRefundsWhileClaimWindowOpen() public {
        uint256 a = _play(alice, 500);
        _sponsor(sponsorA, BASE_SEASON, 5e6);
        _toSeasonEnd(BASE_SEASON);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.SeasonHasLeader.selector, BASE_SEASON));
        arena.refund(a);
        vm.prank(sponsorA);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.SeasonHasLeader.selector, BASE_SEASON));
        arena.refundSponsor(BASE_SEASON);

        vm.warp(arena.seasonEnd(BASE_SEASON) + 7 days - 1);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.SeasonHasLeader.selector, BASE_SEASON));
        arena.refund(a);
    }

    function test_Refund_ClaimedSeasonCannotRefundAnyone() public {
        uint256 a = _play(alice, 500);
        uint256 b = _play(bob, 100);
        _sponsor(sponsorA, BASE_SEASON, 5e6);
        _toSeasonEnd(BASE_SEASON);
        arena.claim(BASE_SEASON);

        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.PrizeAlreadyClaimed.selector, BASE_SEASON));
        arena.refund(a);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.PrizeAlreadyClaimed.selector, BASE_SEASON));
        arena.refund(b);
        vm.prank(sponsorA);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.PrizeAlreadyClaimed.selector, BASE_SEASON));
        arena.refundSponsor(BASE_SEASON);

        // still locked out after the claim window elapses
        vm.warp(arena.seasonEnd(BASE_SEASON) + 30 days);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.PrizeAlreadyClaimed.selector, BASE_SEASON));
        arena.refund(b);
        vm.prank(sponsorA);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.PrizeAlreadyClaimed.selector, BASE_SEASON));
        arena.refundSponsor(BASE_SEASON);

        arena.withdrawFees();
        _assertSolvent();
        assertEq(usdc.balanceOf(address(arena)), 0);
    }

    function test_Refund_ClaimWindowClosedLetsEntrantsAndSponsorsRefund() public {
        uint256 a = _play(alice, 500);
        uint256 b = _play(bob, 100);
        _sponsor(sponsorA, BASE_SEASON, 5e6);
        _sponsor(sponsorB, BASE_SEASON, 6e6);
        uint256 end = arena.seasonEnd(BASE_SEASON);
        vm.warp(end + 7 days);

        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.ClaimWindowClosed.selector, BASE_SEASON));
        arena.claim(BASE_SEASON);

        arena.refund(a); // leader gets refunded too
        arena.refund(b);
        vm.prank(sponsorA);
        arena.refundSponsor(BASE_SEASON);
        vm.prank(sponsorB);
        arena.refundSponsor(BASE_SEASON);

        assertEq(usdc.balanceOf(alice), 10_000e6);
        assertEq(usdc.balanceOf(bob), 10_000e6);
        assertEq(usdc.balanceOf(sponsorA), 10_000e6);
        assertEq(usdc.balanceOf(sponsorB), 10_000e6);
        _assertSolvent();
        assertEq(usdc.balanceOf(address(arena)), 0);
    }

    function test_Refund_PartialRefundsKeepSolvency() public {
        uint256 a = _play(alice, 500);
        _play(bob, 100);
        _sponsor(sponsorA, BASE_SEASON, 5e6);
        vm.warp(arena.seasonEnd(BASE_SEASON) + 7 days);
        arena.refund(a);
        _assertSolvent();
        vm.prank(sponsorA);
        arena.refundSponsor(BASE_SEASON);
        _assertSolvent();
        assertEq(usdc.balanceOf(address(arena)), FEE);
    }

    function test_Solvency_AcrossMultipleSeasons() public {
        _play(alice, 700);
        _sponsor(sponsorA, BASE_SEASON + 1, 4e6);
        _assertSolvent();
        _toSeasonEnd(BASE_SEASON);
        arena.claim(BASE_SEASON);
        _assertSolvent();
        _play(bob, 50);
        _assertSolvent();
        arena.withdrawFees();
        _assertSolvent();
        _toSeasonEnd(BASE_SEASON + 1);
        arena.claim(BASE_SEASON + 1);
        _assertSolvent();
        arena.withdrawFees();
        _assertSolvent();
        assertEq(usdc.balanceOf(address(arena)), 0);
    }
}
