// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {WagersTestBase} from "./ArcStrikeWagers.Base.t.sol";
import {ArcStrikeWagers} from "../ArcStrikeWagers.sol";
import {MockUSDC} from "./MockUSDC.sol";

contract ArcStrikeWagersRoomsTest is WagersTestBase {
    // ---------------------------------------------------------------- constructor
    function test_Constructor_State() public view {
        assertEq(address(w.usdc()), address(usdc));
        assertEq(w.referee(), referee);
        assertEq(w.treasury(), treasury);
        assertEq(w.rakeBps(), RAKE);
        assertEq(w.maxStake(), MAX_STAKE);
        assertEq(w.joinWindow(), JOIN_WINDOW);
        assertEq(w.settleWindow(), SETTLE_WINDOW);
        assertEq(w.minStake(), 100_000);
    }

    function test_Constructor_Reverts() public {
        vm.expectRevert(ArcStrikeWagers.ZeroAddress.selector);
        new ArcStrikeWagers(MockUSDC(address(0)), referee, treasury, 0, 1, 1, 1);
        vm.expectRevert(ArcStrikeWagers.ZeroAddress.selector);
        new ArcStrikeWagers(usdc, address(0), treasury, 0, 1, 1, 1);
        vm.expectRevert(ArcStrikeWagers.ZeroAddress.selector);
        new ArcStrikeWagers(usdc, referee, address(0), 0, 1, 1, 1);
        vm.expectRevert(ArcStrikeWagers.ZeroWindow.selector);
        new ArcStrikeWagers(usdc, referee, treasury, 0, 1, 0, 1);
        vm.expectRevert(ArcStrikeWagers.ZeroWindow.selector);
        new ArcStrikeWagers(usdc, referee, treasury, 0, 1, 1, 0);
        vm.expectRevert(ArcStrikeWagers.ZeroMaxStake.selector);
        new ArcStrikeWagers(usdc, referee, treasury, 0, 0, 1, 1);
        vm.expectRevert(ArcStrikeWagers.ExcessiveRake.selector);
        new ArcStrikeWagers(usdc, referee, treasury, 1001, 1, 1, 1);
    }

    // ---------------------------------------------------------------- createRoom
    function test_CreateRoom_IdDerivationAndState() public {
        bytes32 salt = keccak256("s");
        bytes32 expected = keccak256(abi.encode(alice, salt));
        assertEq(w.roomIdFor(alice, salt), expected);

        vm.expectEmit(true, true, false, true, address(w));
        emit ArcStrikeWagers.RoomCreated(expected, alice, salt, STAKE, 2, uint64(START + JOIN_WINDOW));
        bytes32 id = _create(alice, salt, STAKE, 2);

        assertEq(id, expected);
        (uint96 stake, uint8 maxP, uint8 count, uint8 state, uint64 deadline, uint64 lockedAt) = w.room(id);
        assertEq(stake, STAKE);
        assertEq(maxP, 2);
        assertEq(count, 1);
        assertEq(state, 1);
        assertEq(deadline, START + JOIN_WINDOW);
        assertEq(lockedAt, 0);
        assertTrue(w.isPlayer(id, alice));
        assertEq(usdc.balanceOf(address(w)), STAKE);
        assertEq(w.getPlayers(id).length, 1);
    }

    function test_CreateRoom_SameSaltDifferentCreatorsDiffer() public {
        bytes32 a = _create(alice, bytes32(uint256(1)), STAKE, 2);
        bytes32 b = _create(bob, bytes32(uint256(1)), STAKE, 2);
        assertTrue(a != b);
    }

    function test_CreateRoom_RoomIdCannotBeReused() public {
        _create(alice, bytes32(uint256(1)), STAKE, 2);
        vm.prank(alice);
        vm.expectRevert(ArcStrikeWagers.RoomAlreadyUsed.selector);
        w.createRoom(bytes32(uint256(1)), STAKE, 2);
    }

    function test_CreateRoom_StakeBounds() public {
        vm.startPrank(alice);
        vm.expectRevert(ArcStrikeWagers.InvalidStake.selector);
        w.createRoom(bytes32(uint256(1)), 99_999, 2);
        vm.expectRevert(ArcStrikeWagers.InvalidStake.selector);
        w.createRoom(bytes32(uint256(2)), MAX_STAKE + 1, 2);
        w.createRoom(bytes32(uint256(3)), 100_000, 2); // min ok
        w.createRoom(bytes32(uint256(4)), MAX_STAKE, 2); // max ok
        vm.stopPrank();
    }

    function test_CreateRoom_MaxPlayersBounds() public {
        vm.startPrank(alice);
        vm.expectRevert(ArcStrikeWagers.InvalidPlayerLimit.selector);
        w.createRoom(bytes32(uint256(1)), STAKE, 1);
        vm.expectRevert(ArcStrikeWagers.InvalidPlayerLimit.selector);
        w.createRoom(bytes32(uint256(2)), STAKE, 0);
        vm.expectRevert(ArcStrikeWagers.InvalidPlayerLimit.selector);
        w.createRoom(bytes32(uint256(3)), STAKE, 9);
        w.createRoom(bytes32(uint256(4)), STAKE, 2);
        w.createRoom(bytes32(uint256(5)), STAKE, 8);
        vm.stopPrank();
    }

    function test_CreateRoom_WithoutAllowanceReverts() public {
        address dave = makeAddr("dave");
        usdc.mint(dave, 100e6);
        vm.prank(dave);
        vm.expectRevert();
        w.createRoom(bytes32(uint256(1)), STAKE, 2);
    }

    // ---------------------------------------------------------------- join
    function test_Join_TwoPlayersLockRoom() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 2);
        vm.warp(START + 100);
        vm.expectEmit(true, true, false, false, address(w));
        emit ArcStrikeWagers.PlayerJoined(id, bob);
        vm.expectEmit(true, false, false, true, address(w));
        emit ArcStrikeWagers.RoomLocked(id, uint64(START + 100));
        _join(bob, id);

        (,, uint8 count, uint8 state,, uint64 lockedAt) = w.room(id);
        assertEq(count, 2);
        assertEq(state, 2);
        assertEq(lockedAt, START + 100);
        assertEq(usdc.balanceOf(address(w)), 2 * uint256(STAKE));
    }

    function test_Join_ThreePlayerRoomLocksOnLast() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 3);
        _join(bob, id);
        assertEq(_state(id), 1);
        _join(carol, id);
        assertEq(_state(id), 2);
        assertEq(_count(id), 3);
    }

    function test_Join_Reverts() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 3);
        vm.prank(alice);
        vm.expectRevert(ArcStrikeWagers.AlreadyPlayer.selector);
        w.join(id);

        vm.prank(bob);
        vm.expectRevert(ArcStrikeWagers.RoomNotOpen.selector);
        w.join(bytes32(uint256(999)));

        vm.warp(START + JOIN_WINDOW);
        vm.prank(bob);
        vm.expectRevert(ArcStrikeWagers.JoinWindowClosed.selector);
        w.join(id);
    }

    function test_Join_LockedRoomRejectsExtraPlayer() public {
        bytes32 id = _lockedRoom();
        vm.prank(carol);
        vm.expectRevert(ArcStrikeWagers.RoomNotOpen.selector);
        w.join(id);
    }

    // ---------------------------------------------------------------- leave
    function test_Leave_RefundsLeaver() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 3);
        _join(bob, id);
        uint256 bobBefore = usdc.balanceOf(bob);

        vm.expectEmit(true, true, false, false, address(w));
        emit ArcStrikeWagers.PlayerLeft(id, bob);
        vm.prank(bob);
        w.leave(id);

        assertEq(usdc.balanceOf(bob), bobBefore + STAKE);
        assertFalse(w.isPlayer(id, bob));
        assertEq(_count(id), 1);
        assertEq(_state(id), 1);
        assertEq(w.getPlayers(id).length, 1);
        assertEq(w.getPlayers(id)[0], alice);
        assertEq(usdc.balanceOf(address(w)), STAKE);
    }

    function test_Leave_CannotLeaveTwiceOrIfNotPlayer() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 3);
        _join(bob, id);
        vm.prank(bob);
        w.leave(id);
        vm.prank(bob);
        vm.expectRevert(ArcStrikeWagers.NotPlayer.selector);
        w.leave(id);
        vm.prank(carol);
        vm.expectRevert(ArcStrikeWagers.NotPlayer.selector);
        w.leave(id);
    }

    function test_Leave_LastPlayerCancelsRoomAndCannotDoubleRefund() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 2);
        uint256 before = usdc.balanceOf(alice);
        vm.expectEmit(true, false, false, false, address(w));
        emit ArcStrikeWagers.RoomCancelled(id);
        vm.prank(alice);
        w.leave(id);
        assertEq(_state(id), 4);
        assertEq(usdc.balanceOf(alice), before + STAKE);
        assertEq(usdc.balanceOf(address(w)), 0);

        vm.prank(alice);
        vm.expectRevert(ArcStrikeWagers.NotPlayer.selector);
        w.claimRefund(id);
    }

    function test_Leave_LockedRoomReverts() public {
        bytes32 id = _lockedRoom();
        vm.prank(alice);
        vm.expectRevert(ArcStrikeWagers.RoomNotOpen.selector);
        w.leave(id);
    }

    function test_Leave_AllowedAfterJoinDeadlineUntilCancelled() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 2);
        vm.warp(START + JOIN_WINDOW + 10);
        vm.prank(alice);
        w.leave(id);
        assertEq(usdc.balanceOf(alice), 10_000e6);
    }

    function test_Leave_ThenRejoin() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 3);
        _join(bob, id);
        vm.prank(bob);
        w.leave(id);
        _join(bob, id);
        assertTrue(w.isPlayer(id, bob));
        assertEq(_count(id), 2);
        assertEq(usdc.balanceOf(address(w)), 2 * uint256(STAKE));
    }

    function test_Leave_MiddlePlayerKeepsOthersRefundable() public {
        bytes32 id = _create(alice, bytes32(uint256(1)), STAKE, 4);
        _join(bob, id);
        _join(carol, id);
        vm.prank(alice);
        w.leave(id);
        address[] memory ps = w.getPlayers(id);
        assertEq(ps.length, 2);
        assertTrue(w.isPlayer(id, bob) && w.isPlayer(id, carol));
        vm.warp(START + JOIN_WINDOW);
        w.cancel(id);
        vm.prank(bob);
        w.claimRefund(id);
        vm.prank(carol);
        w.claimRefund(id);
        assertEq(usdc.balanceOf(address(w)), 0);
    }
}
