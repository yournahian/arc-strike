// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ArcStrikeArena} from "../ArcStrikeArena.sol";
import {MockUSDC} from "./MockUSDC.sol";

/// @dev Sum of all liabilities Arena should hold: pots + sponsored pots over a season range + fees.
function arenaLiabilities(ArcStrikeArena a, uint256 fromSeason, uint256 toSeason) view returns (uint256 owed) {
    owed = a.accruedFees();
    for (uint256 s = fromSeason; s <= toSeason; ++s) {
        owed += a.pot(s) + a.sponsoredPot(s);
    }
}

abstract contract ArenaTestBase is Test {
    ArcStrikeArena internal arena;
    MockUSDC internal usdc;

    address internal referee;
    uint256 internal refereePk;
    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");
    address internal carol = makeAddr("carol");
    address internal sponsorA = makeAddr("sponsorA");
    address internal sponsorB = makeAddr("sponsorB");

    uint256 internal constant FEE = 5e6;
    uint64 internal constant SEASON_LEN = 1 days;
    uint16 internal constant FEE_BPS = 500;
    uint256 internal constant BASE_SEASON = 100;
    uint256 internal constant START = BASE_SEASON * 1 days + 1 hours;

    function setUp() public virtual {
        vm.warp(START);
        (referee, refereePk) = makeAddrAndKey("referee");
        usdc = new MockUSDC();
        arena = new ArcStrikeArena(usdc, FEE, SEASON_LEN, referee, treasury, FEE_BPS);
        _fund(alice);
        _fund(bob);
        _fund(carol);
        _fund(sponsorA);
        _fund(sponsorB);
    }

    function _fund(address who) internal {
        usdc.mint(who, 10_000e6);
        vm.prank(who);
        usdc.approve(address(arena), type(uint256).max);
    }

    function _enter(address who) internal returns (uint256 id) {
        vm.prank(who);
        id = arena.enterMatch();
    }

    function _sign(uint256 pk, uint256 matchId, address player, uint256 season, uint32 score)
        internal
        view
        returns (bytes memory)
    {
        bytes32 inner = keccak256(abi.encode(block.chainid, address(arena), matchId, player, season, score));
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", inner));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    /// @dev Enter and submit a referee-signed score for `who` in the current season.
    function _play(address who, uint32 score) internal returns (uint256 id) {
        id = _enter(who);
        uint256 season = arena.currentSeason();
        bytes memory sig = _sign(refereePk, id, who, season, score);
        vm.prank(who);
        arena.submitScore(id, score, sig);
    }

    function _sponsor(address who, uint256 season, uint256 amount) internal {
        vm.prank(who);
        arena.sponsor(season, amount);
    }

    function _toSeasonEnd(uint256 season) internal {
        vm.warp(arena.seasonEnd(season));
    }

    function _assertSolvent() internal view {
        assertEq(
            usdc.balanceOf(address(arena)),
            arenaLiabilities(arena, BASE_SEASON - 1, BASE_SEASON + 12),
            "arena balance != pots + sponsored + fees"
        );
    }
}
