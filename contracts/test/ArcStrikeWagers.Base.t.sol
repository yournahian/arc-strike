// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ArcStrikeWagers} from "../ArcStrikeWagers.sol";
import {MockUSDC} from "./MockUSDC.sol";

/// @dev USDC owed to participants of one room, derived purely from public views.
function wagersRoomLiability(ArcStrikeWagers w, bytes32 id) view returns (uint256 owed) {
    (uint96 stake,, uint8 count, uint8 state,,) = w.room(id);
    if (state == 1 || state == 2) return uint256(stake) * count;
    if (state == 4) {
        address[] memory ps = w.getPlayers(id);
        for (uint256 i; i < ps.length; ++i) {
            if (!w.refundClaimed(id, ps[i])) owed += stake;
        }
    }
}

abstract contract WagersTestBase is Test {
    ArcStrikeWagers internal w;
    MockUSDC internal usdc;

    address internal referee;
    uint256 internal refereePk;
    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");

    uint16 internal constant RAKE = 500; // 5%
    uint96 internal constant MAX_STAKE = 100e6;
    uint64 internal constant JOIN_WINDOW = 1 hours;
    uint64 internal constant SETTLE_WINDOW = 1 days;
    uint96 internal constant STAKE = 10e6;
    uint256 internal constant START = 1_700_000_000;

    function setUp() public virtual {
        vm.warp(START);
        (referee, refereePk) = makeAddrAndKey("referee");
        usdc = new MockUSDC();
        w = new ArcStrikeWagers(usdc, referee, treasury, RAKE, MAX_STAKE, JOIN_WINDOW, SETTLE_WINDOW);
        _fund(alice);
        _fund(bob);
        _fund(carol);
    }

    function _fund(address who) internal {
        usdc.mint(who, 10_000e6);
        vm.prank(who);
        usdc.approve(address(w), type(uint256).max);
    }

    function _sign(uint256 pk, bytes32 roomId, address winner) internal view returns (bytes memory) {
        bytes32 inner = keccak256(abi.encode(block.chainid, address(w), roomId, winner));
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", inner));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _create(address who, bytes32 salt, uint96 stake, uint8 maxPlayers) internal returns (bytes32) {
        vm.prank(who);
        return w.createRoom(salt, stake, maxPlayers);
    }

    function _join(address who, bytes32 roomId) internal {
        vm.prank(who);
        w.join(roomId);
    }

    /// @dev alice creates a 2-player room, bob joins -> locked.
    function _lockedRoom() internal returns (bytes32 roomId) {
        roomId = _create(alice, bytes32(uint256(1)), STAKE, 2);
        _join(bob, roomId);
    }

    function _state(bytes32 roomId) internal view returns (uint8 state) {
        (,,, state,,) = w.room(roomId);
    }

    function _count(bytes32 roomId) internal view returns (uint8 count) {
        (,, count,,,) = w.room(roomId);
    }
}
