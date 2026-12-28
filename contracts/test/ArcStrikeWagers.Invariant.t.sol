// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {WagersTestBase, wagersRoomLiability} from "./ArcStrikeWagers.Base.t.sol";
import {ArcStrikeWagers} from "../ArcStrikeWagers.sol";
import {MockUSDC} from "./MockUSDC.sol";

contract WagersHandler is Test {
    ArcStrikeWagers public w;
    MockUSDC public usdc;
    uint256 public refereePk;
    address[4] public actors;
    bytes32[] public rooms;
    uint256 internal nonce;

    constructor(ArcStrikeWagers _w, MockUSDC _usdc, uint256 _refereePk) {
        w = _w;
        usdc = _usdc;
        refereePk = _refereePk;
        for (uint256 i; i < 4; ++i) {
            actors[i] = makeAddr(string(abi.encodePacked("actor", i)));
            usdc.mint(actors[i], 1_000_000e6);
            vm.prank(actors[i]);
            usdc.approve(address(w), type(uint256).max);
        }
    }

    function roomCount() external view returns (uint256) {
        return rooms.length;
    }

    function _room(uint256 seed) internal view returns (bytes32) {
        return rooms[seed % rooms.length];
    }

    function create(uint256 a, uint96 stake, uint8 maxPlayers) external {
        stake = uint96(bound(stake, 100_000, 100e6));
        maxPlayers = uint8(bound(maxPlayers, 2, 4));
        address who = actors[a % 4];
        vm.prank(who);
        bytes32 id = w.createRoom(bytes32(++nonce), stake, maxPlayers);
        rooms.push(id);
    }

    function join(uint256 r, uint256 a) external {
        if (rooms.length == 0) return;
        vm.prank(actors[a % 4]);
        w.join(_room(r));
    }

    function leave(uint256 r, uint256 a) external {
        if (rooms.length == 0) return;
        vm.prank(actors[a % 4]);
        w.leave(_room(r));
    }

    function settle(uint256 r, uint256 a, bool draw) external {
        if (rooms.length == 0) return;
        bytes32 id = _room(r);
        address winner = draw ? address(0) : actors[a % 4];
        bytes32 inner = keccak256(abi.encode(block.chainid, address(w), id, winner));
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", inner));
        (uint8 v, bytes32 rr, bytes32 s) = vm.sign(refereePk, digest);
        w.settle(id, winner, abi.encodePacked(rr, s, v));
    }

    function cancel(uint256 r) external {
        if (rooms.length == 0) return;
        w.cancel(_room(r));
    }

    function claimRefund(uint256 r, uint256 a) external {
        if (rooms.length == 0) return;
        vm.prank(actors[a % 4]);
        w.claimRefund(_room(r));
    }

    function withdrawRake() external {
        w.withdrawRake();
    }

    function warp(uint256 secs) external {
        skip(bound(secs, 1, 12 hours));
    }
}

contract ArcStrikeWagersInvariantTest is WagersTestBase {
    WagersHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new WagersHandler(w, usdc, refereePk);
        targetContract(address(handler));
    }

    /// PROPERTY: token balance == open/locked stakes + unclaimed refunds + accrued rake.
    function invariant_BalanceEqualsLiabilities() public view {
        uint256 owed = w.accruedRake();
        uint256 n = handler.roomCount();
        for (uint256 i; i < n; ++i) {
            owed += wagersRoomLiability(w, handler.rooms(i));
        }
        assertEq(usdc.balanceOf(address(w)), owed);
    }
}
