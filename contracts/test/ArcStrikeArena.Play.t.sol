// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ArenaTestBase} from "./ArcStrikeArena.Base.t.sol";
import {ArcStrikeArena} from "../ArcStrikeArena.sol";
import {MockUSDC} from "./MockUSDC.sol";

contract ArcStrikeArenaPlayTest is ArenaTestBase {
    // ---------------------------------------------------------------- constructor
    function test_Constructor_State() public view {
        assertEq(address(arena.usdc()), address(usdc));
        assertEq(arena.entryFee(), FEE);
        assertEq(arena.seasonLength(), SEASON_LEN);
        assertEq(arena.referee(), referee);
        assertEq(arena.treasury(), treasury);
        assertEq(arena.feeBps(), FEE_BPS);
        assertEq(arena.nextMatchId(), 1);
        assertEq(arena.currentSeason(), BASE_SEASON);
        assertEq(arena.seasonEnd(BASE_SEASON), (BASE_SEASON + 1) * 1 days);
    }

    function test_Constructor_Reverts() public {
        vm.expectRevert(ArcStrikeArena.ZeroTokenAddress.selector);
        new ArcStrikeArena(MockUSDC(address(0)), FEE, 1, referee, treasury, 0);
        vm.expectRevert(ArcStrikeArena.ZeroEntryFee.selector);
        new ArcStrikeArena(usdc, 0, 1, referee, treasury, 0);
        vm.expectRevert(ArcStrikeArena.ZeroSeasonLength.selector);
        new ArcStrikeArena(usdc, FEE, 0, referee, treasury, 0);
        vm.expectRevert(ArcStrikeArena.ZeroRefereeAddress.selector);
        new ArcStrikeArena(usdc, FEE, 1, address(0), treasury, 0);
        vm.expectRevert(ArcStrikeArena.ZeroTreasuryAddress.selector);
        new ArcStrikeArena(usdc, FEE, 1, referee, address(0), 0);
        vm.expectRevert(ArcStrikeArena.FeeTooHigh.selector);
        new ArcStrikeArena(usdc, FEE, 1, referee, treasury, 1001);
    }

    // ---------------------------------------------------------------- enterMatch
    function test_EnterMatch_RecordsAndPullsFee() public {
        vm.expectEmit(true, true, true, true, address(arena));
        emit ArcStrikeArena.MatchEntered(1, alice, BASE_SEASON, FEE);
        uint256 id = _enter(alice);
        assertEq(id, 1);
        (address player, uint64 season, bool scored, bool refunded) = arena.matches(1);
        assertEq(player, alice);
        assertEq(season, BASE_SEASON);
        assertFalse(scored);
        assertFalse(refunded);
        assertEq(arena.pot(BASE_SEASON), FEE);
        assertEq(arena.nextMatchId(), 2);
        assertEq(usdc.balanceOf(address(arena)), FEE);
        assertEq(_enter(bob), 2);
        _assertSolvent();
    }

    function test_EnterMatch_WithoutAllowanceReverts() public {
        address dave = makeAddr("dave");
        usdc.mint(dave, 100e6);
        vm.prank(dave);
        vm.expectRevert();
        arena.enterMatch();
    }

    // ---------------------------------------------------------------- submitScore
    function test_SubmitScore_SetsLeader() public {
        uint256 id = _enter(alice);
        bytes memory sig = _sign(refereePk, id, alice, BASE_SEASON, 1234);
        vm.expectEmit(true, true, true, true, address(arena));
        emit ArcStrikeArena.ScoreSubmitted(id, alice, BASE_SEASON, 1234);
        vm.prank(alice);
        arena.submitScore(id, 1234, sig);
        (address p, uint32 score, uint256 mid) = arena.best(BASE_SEASON);
        assertEq(p, alice);
        assertEq(score, 1234);
        assertEq(mid, id);
        (,, bool scored,) = arena.matches(id);
        assertTrue(scored);
    }

    function test_SubmitScore_HigherReplacesTieKeepsEarliest() public {
        _play(alice, 100);
        _play(bob, 100); // tie: alice stays
        (address p,,) = arena.best(BASE_SEASON);
        assertEq(p, alice);
        _play(carol, 101);
        (p,,) = arena.best(BASE_SEASON);
        assertEq(p, carol);
        _play(bob, 50); // lower: no change
        (p,,) = arena.best(BASE_SEASON);
        assertEq(p, carol);
    }

    function test_SubmitScore_ZeroScoreNeverLeads() public {
        _play(alice, 0);
        (address p,,) = arena.best(BASE_SEASON);
        assertEq(p, address(0));
    }

    function test_SubmitScore_MaxScoreAllowedAndAboveReverts() public {
        uint256 id = _enter(alice);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.ScoreTooHigh.selector, uint32(5001)));
        arena.submitScore(id, 5001, _sign(refereePk, id, alice, BASE_SEASON, 5001));
        vm.prank(alice);
        arena.submitScore(id, 5000, _sign(refereePk, id, alice, BASE_SEASON, 5000));
    }

    function test_SubmitScore_WrongSignerReverts() public {
        uint256 id = _enter(alice);
        (, uint256 badPk) = makeAddrAndKey("mallory");
        bytes memory sig = _sign(badPk, id, alice, BASE_SEASON, 10);
        vm.prank(alice);
        vm.expectRevert(ArcStrikeArena.InvalidRefereeSignature.selector);
        arena.submitScore(id, 10, sig);
    }

    function test_SubmitScore_SignatureBoundToScore() public {
        uint256 id = _enter(alice);
        bytes memory sig = _sign(refereePk, id, alice, BASE_SEASON, 10);
        vm.prank(alice);
        vm.expectRevert(ArcStrikeArena.InvalidRefereeSignature.selector);
        arena.submitScore(id, 4000, sig);
    }

    function test_SubmitScore_SignatureBoundToMatch() public {
        uint256 id1 = _enter(alice);
        uint256 id2 = _enter(alice);
        bytes memory sig1 = _sign(refereePk, id1, alice, BASE_SEASON, 10);
        vm.prank(alice);
        vm.expectRevert(ArcStrikeArena.InvalidRefereeSignature.selector);
        arena.submitScore(id2, 10, sig1);
    }

    function test_SubmitScore_OnlyMatchPlayer() public {
        uint256 id = _enter(alice);
        bytes memory sig = _sign(refereePk, id, alice, BASE_SEASON, 10);
        vm.prank(bob);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.NotMatchPlayer.selector, id));
        arena.submitScore(id, 10, sig);
    }

    function test_SubmitScore_UnknownMatchAndDoubleSubmit() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.MatchNotFound.selector, uint256(42)));
        arena.submitScore(42, 1, "");

        uint256 id = _play(alice, 10);
        bytes memory sig = _sign(refereePk, id, alice, BASE_SEASON, 20);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.MatchAlreadyScored.selector, id));
        arena.submitScore(id, 20, sig);
    }

    function test_SubmitScore_AfterSeasonEndReverts() public {
        uint256 id = _enter(alice);
        bytes memory sig = _sign(refereePk, id, alice, BASE_SEASON, 10);
        _toSeasonEnd(BASE_SEASON);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.SeasonEnded.selector, BASE_SEASON));
        arena.submitScore(id, 10, sig);
    }

    // ---------------------------------------------------------------- claim
    function test_Claim_PaysPotPlusSponsoredMinusFee() public {
        _play(alice, 300);
        _play(bob, 900);
        _play(carol, 500);
        _sponsor(sponsorA, BASE_SEASON, 30e6);
        uint256 prize = 3 * FEE + 30e6;
        uint256 fee = prize * FEE_BPS / 10_000;
        _assertSolvent();

        _toSeasonEnd(BASE_SEASON);
        uint256 bobBefore = usdc.balanceOf(bob);
        vm.expectEmit(true, true, false, true, address(arena));
        emit ArcStrikeArena.PrizeClaimed(BASE_SEASON, bob, prize - fee);
        vm.prank(carol); // anyone can trigger
        arena.claim(BASE_SEASON);

        assertEq(usdc.balanceOf(bob), bobBefore + prize - fee);
        assertEq(arena.accruedFees(), fee);
        assertTrue(arena.claimed(BASE_SEASON));
        assertEq(arena.pot(BASE_SEASON), 0);
        assertEq(arena.sponsoredPot(BASE_SEASON), 0);
        _assertSolvent();
    }

    function test_WithdrawFees_PaysTreasury() public {
        _play(alice, 300);
        _play(bob, 100);
        _toSeasonEnd(BASE_SEASON);
        arena.claim(BASE_SEASON);
        uint256 fee = 2 * FEE * FEE_BPS / 10_000;
        assertEq(arena.accruedFees(), fee);

        vm.expectEmit(true, false, false, true, address(arena));
        emit ArcStrikeArena.FeesWithdrawn(treasury, fee);
        vm.prank(bob);
        arena.withdrawFees();
        assertEq(usdc.balanceOf(treasury), fee);
        assertEq(arena.accruedFees(), 0);
        _assertSolvent();
        assertEq(usdc.balanceOf(address(arena)), 0);
    }

    function test_Claim_Reverts() public {
        _play(alice, 300);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.SeasonNotEnded.selector, BASE_SEASON));
        arena.claim(BASE_SEASON);

        _toSeasonEnd(BASE_SEASON);
        arena.claim(BASE_SEASON);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.PrizeAlreadyClaimed.selector, BASE_SEASON));
        arena.claim(BASE_SEASON);
    }

    function test_Claim_NoLeaderReverts() public {
        _play(alice, 0);
        _toSeasonEnd(BASE_SEASON);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.NoLeader.selector, BASE_SEASON));
        arena.claim(BASE_SEASON);
    }

    function test_Claim_LastSecondOfWindowSucceeds() public {
        _play(alice, 300);
        uint256 end = arena.seasonEnd(BASE_SEASON);
        vm.warp(end + 7 days - 1);
        arena.claim(BASE_SEASON);
        assertTrue(arena.claimed(BASE_SEASON));
    }

    function test_Claim_AtWindowEndReverts() public {
        _play(alice, 300);
        vm.warp(arena.seasonEnd(BASE_SEASON) + 7 days);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.ClaimWindowClosed.selector, BASE_SEASON));
        arena.claim(BASE_SEASON);
    }

    function test_WithdrawFees_ZeroIsNoop() public {
        arena.withdrawFees();
        assertEq(usdc.balanceOf(treasury), 0);
    }

    // ---------------------------------------------------------------- sponsor
    function test_Sponsor_CurrentAndFutureSeasons() public {
        vm.expectEmit(true, true, false, true, address(arena));
        emit ArcStrikeArena.Sponsored(BASE_SEASON, sponsorA, 10e6);
        _sponsor(sponsorA, BASE_SEASON, 10e6);
        _sponsor(sponsorA, BASE_SEASON + 4, 7e6); // furthest allowed
        _sponsor(sponsorB, BASE_SEASON + 4, 3e6);
        assertEq(arena.sponsoredPot(BASE_SEASON), 10e6);
        assertEq(arena.sponsoredPot(BASE_SEASON + 4), 10e6);
        assertEq(arena.sponsorBalance(BASE_SEASON + 4, sponsorA), 7e6);
        assertEq(arena.totalPrize(BASE_SEASON + 4), 10e6);
        _assertSolvent();
    }

    function test_Sponsor_OutOfRangeReverts() public {
        vm.prank(sponsorA);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.InvalidSponsorSeason.selector, BASE_SEASON - 1));
        arena.sponsor(BASE_SEASON - 1, 1e6);
        vm.prank(sponsorA);
        vm.expectRevert(abi.encodeWithSelector(ArcStrikeArena.InvalidSponsorSeason.selector, BASE_SEASON + 5));
        arena.sponsor(BASE_SEASON + 5, 1e6);
        vm.prank(sponsorA);
        vm.expectRevert(ArcStrikeArena.ZeroSponsorAmount.selector);
        arena.sponsor(BASE_SEASON, 0);
    }

    function test_Sponsor_FutureSeasonPrizeReachesWinner() public {
        uint256 future = BASE_SEASON + 2;
        _sponsor(sponsorA, future, 20e6);
        vm.warp(future * 1 days + 10);
        assertEq(arena.currentSeason(), future);
        _play(alice, 1000);
        _toSeasonEnd(future);
        uint256 prize = FEE + 20e6;
        uint256 fee = prize * FEE_BPS / 10_000;
        uint256 before = usdc.balanceOf(alice);
        arena.claim(future);
        assertEq(usdc.balanceOf(alice), before + prize - fee);
        _assertSolvent();
    }
}
