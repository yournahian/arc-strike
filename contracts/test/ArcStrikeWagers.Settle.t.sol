// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {WagersTestBase} from "./ArcStrikeWagers.Base.t.sol";
import {ArcStrikeWagers} from "../ArcStrikeWagers.sol";

contract ArcStrikeWagersSettleTest is WagersTestBase {
    uint256 internal constant POT = 2 * uint256(STAKE);
    uint256 internal constant RAKE_AMT = POT * RAKE / 10_000;

    // ---------------------------------------------------------------- settle
    function test_Settle_PaysWinnerPotMinusRakeAndAccruesRake() public {
        bytes32 id = _lockedRoom();
        uint256 aliceBefore = usdc.balanceOf(alice);
        bytes memory sig = _sign(refereePk, id, alice);

        vm.expectEmit(true, true, false, true, address(w));
        emit ArcStrikeWagers.RoomSettled(id, alice, POT - RAKE_AMT, RAKE_AMT);
        w.settle(id, alice, sig); // anyone may relay

        assertEq(usdc.balanceOf(alice), aliceBefore + POT - RAKE_AMT);
        assertEq(w.accruedRake(), RAKE_AMT);
        assertEq(_state(id), 3);
        assertEq(usdc.balanceOf(address(w)), RAKE_AMT);
    }

    function test_WithdrawRake_PaysTreasury() public {
        bytes32 id = _lockedRoom();
        w.settle(id, bob, _sign(refereePk, id, bob));

        vm.expectEmit(true, false, false, true, address(w));
        emit ArcStrikeWagers.RakeWithdrawn(treasury, RAKE_AMT);
        vm.prank(carol); // anyone can trigger
        w.withdrawRake();

        assertEq(usdc.balanceOf(treasury), RAKE_AMT);
        assertEq(w.accruedRake(), 0);
        assertEq(usdc.balanceOf(address(w)), 0);

        w.withdrawRake(); // zero is a harmless no-op
        assertEq(usdc.balanceOf(treasury), RAKE_AMT);
    }

    function test_Settle_WrongSignerReverts() public {
        bytes32 id = _lockedRoom();
        (, uint256 badPk) = makeAddrAndKey("mallory");
        bytes memory sig = _sign(badPk, id, alice);
        vm.expectRevert(ArcStrikeWagers.InvalidSignature.selector);
        w.settle(id, alice, sig);
        assertEq(_state(id), 2);
    }

    function test_Settle_GarbageSignatureReverts() public {
        bytes32 id = _lockedRoom();
        vm.expectRevert(ArcStrikeWagers.InvalidSignature.selector);
        w.settle(id, alice, hex"1234");
        vm.expectRevert(ArcStrikeWagers.InvalidSignature.selector);
        w.settle(id, alice, new bytes(65));
    }

    function test_Settle_SignatureForDifferentWinnerReverts() public {
        bytes32 id = _lockedRoom();
        bytes memory sigForBob = _sign(refereePk, id, bob);
        vm.expectRevert(ArcStrikeWagers.InvalidSignature.selector);
        w.settle(id, alice, sigForBob);
    }

    function test_Settle_NonPlayerWinnerReverts() public {
        bytes32 id = _lockedRoom();
        bytes memory sig = _sign(refereePk, id, carol);
        vm.expectRevert(ArcStrikeWagers.InvalidWinner.selector);
        w.settle(id, carol, sig);
    }

    function test_Settle_ReplayReverts() public {
        bytes32 id = _lockedRoom();
        bytes memory sig = _sign(refereePk, id, alice);
        w.settle(id, alice, sig);
        vm.expectRevert(ArcStrikeWagers.RoomNotLocked.selector);
        w.settle(id, alice, sig);
    }

    function test_Settle_SignatureFromAnotherRoomReverts() public {
        bytes32 id1 = _lockedRoom();
        bytes32 id2 = _create(alice, bytes32(uint256(2)), STAKE, 2);
        _join(bob, id2);
        bytes memory sig1 = _sign(refereePk, id1, alice);
        vm.expectRevert(ArcStrikeWagers.InvalidSignature.selector);
        w.settle(id2, alice, sig1);
        assertEq(_state(id2), 2);
    }

    function test_Settle_OpenOrUnknownRoomReverts() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 2);
        bytes memory sig = _sign(refereePk, id, alice);
        vm.expectRevert(ArcStrikeWagers.RoomNotLocked.selector);
        w.settle(id, alice, sig);
        bytes32 unknown = bytes32(uint256(77));
        vm.expectRevert(ArcStrikeWagers.RoomNotLocked.selector);
        w.settle(unknown, alice, _sign(refereePk, unknown, alice));
    }

    function test_Settle_ThreePlayerPot() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 3);
        _join(bob, id);
        _join(carol, id);
        uint256 before = usdc.balanceOf(carol);
        w.settle(id, carol, _sign(refereePk, id, carol));
        uint256 pot = 3 * uint256(STAKE);
        uint256 rake = pot * RAKE / 10_000;
        assertEq(usdc.balanceOf(carol), before + pot - rake);
        assertEq(w.accruedRake(), rake);
    }

    function test_Settle_BlockedWinnerRevertsAndRoomCanStillCancel() public {
        bytes32 id = _lockedRoom();
        usdc.setBlocked(alice, true);
        bytes memory sig = _sign(refereePk, id, alice);
        vm.expectRevert();
        w.settle(id, alice, sig);
        assertEq(_state(id), 2, "state rolled back");

        vm.warp(START + SETTLE_WINDOW);
        w.cancel(id);
        assertEq(_state(id), 4);
    }

    // ---------------------------------------------------------------- draw
    function test_Draw_CancelsAndRefundsFullStakesNoRake() public {
        bytes32 id = _lockedRoom();
        vm.expectEmit(true, true, false, true, address(w));
        emit ArcStrikeWagers.RoomSettled(id, address(0), 0, 0);
        w.settle(id, address(0), _sign(refereePk, id, address(0)));

        assertEq(_state(id), 4);
        assertEq(w.accruedRake(), 0);
        assertEq(usdc.balanceOf(address(w)), POT);

        vm.prank(alice);
        w.claimRefund(id);
        vm.prank(bob);
        w.claimRefund(id);
        assertEq(usdc.balanceOf(alice), 10_000e6);
        assertEq(usdc.balanceOf(bob), 10_000e6);
        assertEq(usdc.balanceOf(address(w)), 0);

        vm.prank(alice);
        vm.expectRevert(ArcStrikeWagers.AlreadyRefunded.selector);
        w.claimRefund(id);
    }

    function test_Draw_RequiresRefereeSignature() public {
        bytes32 id = _lockedRoom();
        (, uint256 badPk) = makeAddrAndKey("mallory");
        bytes memory sig = _sign(badPk, id, address(0));
        vm.expectRevert(ArcStrikeWagers.InvalidSignature.selector);
        w.settle(id, address(0), sig);
    }

    // ---------------------------------------------------------------- cancel
    function test_Cancel_UnfilledRoomAfterJoinDeadline() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 2);
        vm.expectRevert(ArcStrikeWagers.CancellationUnavailable.selector);
        w.cancel(id);
        vm.warp(START + JOIN_WINDOW - 1);
        vm.expectRevert(ArcStrikeWagers.CancellationUnavailable.selector);
        w.cancel(id);

        vm.warp(START + JOIN_WINDOW);
        vm.expectEmit(true, false, false, false, address(w));
        emit ArcStrikeWagers.RoomCancelled(id);
        vm.prank(carol); // anyone
        w.cancel(id);
        assertEq(_state(id), 4);

        vm.expectEmit(true, true, false, true, address(w));
        emit ArcStrikeWagers.RefundClaimed(id, alice, STAKE);
        vm.prank(alice);
        w.claimRefund(id);
        assertEq(usdc.balanceOf(alice), 10_000e6);
        assertEq(usdc.balanceOf(address(w)), 0);

        vm.prank(alice);
        vm.expectRevert(ArcStrikeWagers.AlreadyRefunded.selector);
        w.claimRefund(id);
    }

    function test_Cancel_LockedRoomAfterSettleWindow() public {
        bytes32 id = _lockedRoom();
        vm.warp(START + SETTLE_WINDOW - 1);
        vm.expectRevert(ArcStrikeWagers.CancellationUnavailable.selector);
        w.cancel(id);

        vm.warp(START + SETTLE_WINDOW);
        w.cancel(id);
        vm.prank(alice);
        w.claimRefund(id);
        vm.prank(bob);
        w.claimRefund(id);
        assertEq(usdc.balanceOf(alice), 10_000e6);
        assertEq(usdc.balanceOf(bob), 10_000e6);
        assertEq(usdc.balanceOf(address(w)), 0);
        assertEq(w.accruedRake(), 0);

        vm.prank(bob);
        vm.expectRevert(ArcStrikeWagers.AlreadyRefunded.selector);
        w.claimRefund(id);
    }

    function test_Cancel_CannotCancelTwiceSettledOrUnknown() public {
        bytes32 id = _lockedRoom();
        w.settle(id, alice, _sign(refereePk, id, alice));
        vm.warp(START + 10 days);
        vm.expectRevert(ArcStrikeWagers.CancellationUnavailable.selector);
        w.cancel(id);
        vm.expectRevert(ArcStrikeWagers.CancellationUnavailable.selector);
        w.cancel(bytes32(uint256(5)));
    }

    function test_Cancel_ThenSettleAndJoinRevert() public {
        bytes32 id = _lockedRoom();
        vm.warp(START + SETTLE_WINDOW);
        w.cancel(id);
        bytes memory sig = _sign(refereePk, id, alice);
        vm.expectRevert(ArcStrikeWagers.RoomNotLocked.selector);
        w.settle(id, alice, sig);
        vm.expectRevert(ArcStrikeWagers.CancellationUnavailable.selector);
        w.cancel(id);
    }

    function test_ClaimRefund_Reverts() public {
        bytes32 id = _lockedRoom();
        vm.prank(alice);
        vm.expectRevert(ArcStrikeWagers.RoomNotCancelled.selector);
        w.claimRefund(id);

        vm.warp(START + SETTLE_WINDOW);
        w.cancel(id);
        vm.prank(carol);
        vm.expectRevert(ArcStrikeWagers.NotPlayer.selector);
        w.claimRefund(id);
    }

    function test_ClaimRefund_SettledRoomHasNoRefund() public {
        bytes32 id = _lockedRoom();
        w.settle(id, alice, _sign(refereePk, id, alice));
        vm.prank(bob);
        vm.expectRevert(ArcStrikeWagers.RoomNotCancelled.selector);
        w.claimRefund(id);
    }

    // ---------------------------------------------------------------- blocklist isolation
    function test_BlockedPlayerCannotBlockOthersRefund() public {
        bytes32 id = _lockedRoom();
        usdc.setBlocked(bob, true);
        vm.warp(START + SETTLE_WINDOW);
        w.cancel(id);

        vm.prank(bob);
        vm.expectRevert();
        w.claimRefund(id);

        vm.prank(alice);
        w.claimRefund(id);
        assertEq(usdc.balanceOf(alice), 10_000e6);

        // bob's failed claim did not burn his claim; unblocking lets him recover.
        usdc.setBlocked(bob, false);
        vm.prank(bob);
        w.claimRefund(id);
        assertEq(usdc.balanceOf(bob), 10_000e6);
        assertEq(usdc.balanceOf(address(w)), 0);
    }

    function test_BlockedPlayerCannotBlockOthersRefund_Draw() public {
        bytes32 id = _lockedRoom();
        usdc.setBlocked(alice, true);
        w.settle(id, address(0), _sign(refereePk, id, address(0)));
        vm.prank(alice);
        vm.expectRevert();
        w.claimRefund(id);
        vm.prank(bob);
        w.claimRefund(id);
        assertEq(usdc.balanceOf(bob), 10_000e6);
    }

    function test_BlockedLeaverDoesNotAffectOthers() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 3);
        _join(bob, id);
        usdc.setBlocked(bob, true);
        vm.prank(bob);
        vm.expectRevert();
        w.leave(id);
        assertTrue(w.isPlayer(id, bob), "failed leave rolled back");
        vm.prank(alice);
        w.leave(id);
        assertEq(usdc.balanceOf(alice), 10_000e6);
    }
}
