// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {WagersTestBase, wagersRoomLiability} from "./ArcStrikeWagers.Base.t.sol";

contract ArcStrikeWagersFuzzTest is WagersTestBase {
    address[] internal players;

    function _solvent(bytes32 id) internal view {
        assertEq(
            usdc.balanceOf(address(w)),
            wagersRoomLiability(w, id) + w.accruedRake(),
            "balance != stakes + refunds + rake"
        );
    }

    function _makePlayers(uint8 n) internal {
        for (uint256 i; i < n; ++i) {
            address p = makeAddr(string(abi.encodePacked("fuzzPlayer", i)));
            _fund(p);
            players.push(p);
        }
    }

    /// path 0: settle to a winner, 1: draw, 2: locked-room timeout cancel, 3: unfilled-room cancel
    function testFuzz_BalanceAlwaysEqualsLiabilities(uint96 stake, uint8 n, uint8 path, uint8 winnerSeed, uint8 filled)
        public
    {
        stake = uint96(bound(stake, w.minStake(), MAX_STAKE));
        n = uint8(bound(n, 2, 8));
        path = uint8(bound(path, 0, 3));
        uint8 m = path == 3 ? uint8(bound(filled, 1, n - 1)) : n;
        _makePlayers(n);

        bytes32 id = _create(players[0], keccak256("fz"), stake, n);
        _solvent(id);
        for (uint256 i = 1; i < m; ++i) {
            _join(players[i], id);
            _solvent(id);
        }
        assertEq(_state(id), path == 3 ? 1 : 2);
        assertEq(usdc.balanceOf(address(w)), uint256(stake) * m);

        if (path == 0) {
            address winner = players[winnerSeed % n];
            uint256 pot = uint256(stake) * n;
            uint256 rake = pot * RAKE / 10_000;
            uint256 before = usdc.balanceOf(winner);
            w.settle(id, winner, _sign(refereePk, id, winner));
            assertEq(usdc.balanceOf(winner), before + pot - rake);
            assertEq(w.accruedRake(), rake);
            _solvent(id);
            w.withdrawRake();
            assertEq(usdc.balanceOf(treasury), rake);
            _solvent(id);
            assertEq(usdc.balanceOf(address(w)), 0);
        } else {
            if (path == 1) {
                w.settle(id, address(0), _sign(refereePk, id, address(0)));
            } else if (path == 2) {
                vm.warp(START + SETTLE_WINDOW);
                w.cancel(id);
            } else {
                vm.warp(START + JOIN_WINDOW);
                w.cancel(id);
            }
            assertEq(w.accruedRake(), 0);
            _solvent(id);
            for (uint256 i; i < m; ++i) {
                uint256 before = usdc.balanceOf(players[i]);
                vm.prank(players[i]);
                w.claimRefund(id);
                assertEq(usdc.balanceOf(players[i]), before + stake, "full stake refunded");
                _solvent(id);
            }
            assertEq(usdc.balanceOf(address(w)), 0);
        }
    }

    function testFuzz_LeaveRefundsExactStake(uint96 stake, uint8 n) public {
        stake = uint96(bound(stake, w.minStake(), MAX_STAKE));
        n = uint8(bound(n, 3, 8));
        _makePlayers(n);
        bytes32 id = _create(players[0], keccak256("lv"), stake, n);
        _join(players[1], id);
        uint256 before = usdc.balanceOf(players[1]);
        vm.prank(players[1]);
        w.leave(id);
        assertEq(usdc.balanceOf(players[1]), before + stake);
        _solvent(id);
    }
}
