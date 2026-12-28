// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {ArcStrikeShop} from "../ArcStrikeShop.sol";
import {MockUSDC} from "./MockUSDC.sol";

contract ShopHandler is Test {
    ArcStrikeShop public shop;
    MockUSDC public usdc;
    address public treasury;
    address[3] public buyers;
    uint256 public ghostPaid;

    constructor(ArcStrikeShop _shop, MockUSDC _usdc, address _treasury) {
        shop = _shop;
        usdc = _usdc;
        treasury = _treasury;
        for (uint256 i; i < 3; ++i) {
            buyers[i] = makeAddr(string(abi.encodePacked("buyer", i)));
            usdc.mint(buyers[i], 1_000_000e6);
            vm.prank(buyers[i]);
            usdc.approve(address(shop), type(uint256).max);
        }
    }

    function buyCosmetic(uint256 who, uint256 qty) external {
        qty = bound(qty, 1, 20);
        address b = buyers[who % 3];
        vm.prank(b);
        shop.buy(1, qty);
        ghostPaid += qty * 3e6;
    }

    function buyPass(uint256 who) external {
        address b = buyers[who % 3];
        vm.prank(b);
        shop.buy(1_000_001, 1);
        ghostPaid += 9e6;
    }
}

contract ArcStrikeShopInvariantTest is Test {
    ArcStrikeShop internal shop;
    MockUSDC internal usdc;
    ShopHandler internal handler;
    address internal treasury = makeAddr("treasury");

    function setUp() public {
        usdc = new MockUSDC();
        shop = new ArcStrikeShop(usdc, treasury, address(this), "u", 250);
        shop.setItem(1, 3e6, 0, 0, true);
        shop.setItem(1_000_001, 9e6, 0, 1, true);
        handler = new ShopHandler(shop, usdc, treasury);
        targetContract(address(handler));
    }

    /// PROPERTY: the shop never custodies USDC.
    function invariant_ShopHoldsNoUsdc() public view {
        assertEq(usdc.balanceOf(address(shop)), 0);
    }

    /// PROPERTY: the treasury received exactly what buyers paid.
    function invariant_TreasuryReceivedAllPayments() public view {
        assertEq(usdc.balanceOf(treasury), handler.ghostPaid());
    }
}
