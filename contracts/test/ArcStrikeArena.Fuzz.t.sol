// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ArenaTestBase, arenaLiabilities} from "./ArcStrikeArena.Base.t.sol";
import {ArcStrikeArena} from "../ArcStrikeArena.sol";
import {MockUSDC} from "./MockUSDC.sol";

contract ArcStrikeArenaFuzzTest is ArenaTestBase {
    function testFuzz_ClaimPayoutAndFeeMath(uint8 entrants, uint96 sponsorAmt, uint16 feeBps, uint16 winnerSeed) public {
        entrants = uint8(bound(entrants, 1, 12));
        sponsorAmt = uint96(bound(sponsorAmt, 0, 1_000e6));
        feeBps = uint16(bound(feeBps, 0, 1000));
        arena = new ArcStrikeArena(usdc, FEE, SEASON_LEN, referee, treasury, feeBps);
        address[] memory ps = new address[](entrants);
        for (uint256 i; i < entrants; ++i) {
            ps[i] = makeAddr(string(abi.encodePacked("p", i)));
            _fund(ps[i]);
        }
        _fund(sponsorA);
        if (sponsorAmt > 0) _sponsor(sponsorA, BASE_SEASON, sponsorAmt);

        uint256 winnerIdx = winnerSeed % entrants;
        for (uint256 i; i < entrants; ++i) {
            uint256 id = _enter(ps[i]);
            uint32 score = i == winnerIdx ? 4000 : uint32(100 + i);
            bytes memory sig = _sign(refereePk, id, ps[i], BASE_SEASON, score);
            vm.prank(ps[i]);
            arena.submitScore(id, score, sig);
        }
        _toSeasonEnd(BASE_SEASON);

        uint256 prize = uint256(entrants) * FEE + sponsorAmt;
        uint256 fee = prize * feeBps / 10_000;
        uint256 before = usdc.balanceOf(ps[winnerIdx]);
        arena.claim(BASE_SEASON);
        assertEq(usdc.balanceOf(ps[winnerIdx]), before + prize - fee);
        assertEq(arena.accruedFees(), fee);
        assertEq(usdc.balanceOf(address(arena)), fee);
        arena.withdrawFees();
        assertEq(usdc.balanceOf(treasury), fee);
        assertEq(usdc.balanceOf(address(arena)), 0);
    }

    function testFuzz_LeaderlessRefundsAreComplete(uint8 entrants, uint96 sponsorAmt) public {
        entrants = uint8(bound(entrants, 1, 12));
        sponsorAmt = uint96(bound(sponsorAmt, 1, 1_000e6));
        _sponsor(sponsorA, BASE_SEASON, sponsorAmt);
        uint256[] memory ids = new uint256[](entrants);
        for (uint256 i; i < entrants; ++i) {
            ids[i] = _enter(alice);
        }
        _toSeasonEnd(BASE_SEASON);
        for (uint256 i; i < entrants; ++i) {
            arena.refund(ids[i]);
        }
        vm.prank(sponsorA);
        arena.refundSponsor(BASE_SEASON);
        assertEq(usdc.balanceOf(address(arena)), 0);
        assertEq(usdc.balanceOf(alice), 10_000e6);
        assertEq(usdc.balanceOf(sponsorA), 10_000e6);
    }
}

contract ArenaHandler is Test {
    ArcStrikeArena public arena;
    MockUSDC public usdc;
    uint256 public refereePk;
    address[3] public actors;
    uint256 public matchCount;
    uint256 public baseSeason;

    constructor(ArcStrikeArena _arena, MockUSDC _usdc, uint256 _pk) {
        arena = _arena;
        usdc = _usdc;
        refereePk = _pk;
        baseSeason = _arena.currentSeason();
        for (uint256 i; i < 3; ++i) {
            actors[i] = makeAddr(string(abi.encodePacked("actor", i)));
            usdc.mint(actors[i], 1_000_000e6);
            vm.prank(actors[i]);
            usdc.approve(address(arena), type(uint256).max);
        }
    }

    function enter(uint256 a) external {
        vm.prank(actors[a % 3]);
        arena.enterMatch();
        matchCount++;
    }

    function score(uint256 id, uint32 sc) external {
        if (matchCount == 0) return;
        id = bound(id, 1, matchCount);
        sc = uint32(bound(sc, 0, 5000));
        (address player, uint64 season,,) = arena.matches(id);
        bytes32 inner = keccak256(abi.encode(block.chainid, address(arena), id, player, uint256(season), sc));
        bytes32 digest = keccak256(abi.encodePacked("\x19Ethereum Signed Message:\n32", inner));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(refereePk, digest);
        vm.prank(player);
        arena.submitScore(id, sc, abi.encodePacked(r, s, v));
    }

    function sponsor(uint256 a, uint256 offset, uint256 amount) external {
        offset = bound(offset, 0, 4);
        amount = bound(amount, 1, 100e6);
        uint256 season = arena.currentSeason() + offset;
        vm.prank(actors[a % 3]);
        arena.sponsor(season, amount);
    }

    function claim(uint256 offset) external {
        arena.claim(_pastSeason(offset));
    }

    function refund(uint256 id) external {
        if (matchCount == 0) return;
        arena.refund(bound(id, 1, matchCount));
    }

    function refundSponsor(uint256 a, uint256 offset) external {
        uint256 season = _pastSeason(offset);
        vm.prank(actors[a % 3]);
        arena.refundSponsor(season);
    }

    function withdrawFees() external {
        arena.withdrawFees();
    }

    function warp(uint256 secs) external {
        skip(bound(secs, 1, 12 hours));
    }

    function _pastSeason(uint256 offset) internal view returns (uint256) {
        uint256 cur = arena.currentSeason();
        uint256 span = cur - baseSeason + 1;
        return baseSeason + (offset % span);
    }
}

contract ArcStrikeArenaInvariantTest is ArenaTestBase {
    ArenaHandler internal handler;

    function setUp() public override {
        super.setUp();
        handler = new ArenaHandler(arena, usdc, refereePk);
        targetContract(address(handler));
    }

    /// PROPERTY: balance == sum(pot + sponsoredPot) + accruedFees at all times.
    function invariant_ArenaSolvent() public view {
        uint256 last = arena.currentSeason() + 5;
        assertEq(usdc.balanceOf(address(arena)), arenaLiabilities(arena, BASE_SEASON, last));
    }
}
