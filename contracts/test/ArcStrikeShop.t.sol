// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {Test} from "forge-std/Test.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {IERC2981} from "@openzeppelin/contracts/interfaces/IERC2981.sol";
import {IERC1155} from "@openzeppelin/contracts/token/ERC1155/IERC1155.sol";
import {ArcStrikeShop} from "../ArcStrikeShop.sol";
import {MockUSDC} from "./MockUSDC.sol";

contract ArcStrikeShopTest is Test {
    ArcStrikeShop internal shop;
    MockUSDC internal usdc;

    address internal owner = makeAddr("owner");
    address internal treasury = makeAddr("treasury");
    address internal alice = makeAddr("alice");
    address internal bob = makeAddr("bob");

    uint256 internal constant COSMETIC = 7;
    uint256 internal constant SEASON = 3;
    uint256 internal constant PASS = 1_000_000 + 3;
    uint128 internal constant PRICE = 2e6;
    uint128 internal constant PASS_PRICE = 10e6;
    uint96 internal constant ROYALTY = 500;

    function setUp() public {
        usdc = new MockUSDC();
        shop = new ArcStrikeShop(usdc, treasury, owner, "ipfs://x/{id}.json", ROYALTY);
        usdc.mint(alice, 1_000e6);
        usdc.mint(bob, 1_000e6);
        vm.prank(alice);
        usdc.approve(address(shop), type(uint256).max);
        vm.prank(bob);
        usdc.approve(address(shop), type(uint256).max);

        vm.startPrank(owner);
        shop.setItem(COSMETIC, PRICE, 10, 0, true);
        shop.setItem(PASS, PASS_PRICE, 0, 1, true);
        vm.stopPrank();
    }

    // ---------------------------------------------------------------- constructor
    function test_Constructor_State() public view {
        assertEq(address(shop.usdc()), address(usdc));
        assertEq(shop.treasury(), treasury);
        assertEq(shop.owner(), owner);
        assertEq(shop.royaltyBps(), ROYALTY);
        assertEq(shop.PASS_BASE(), 1_000_000);
    }

    function test_Constructor_Reverts() public {
        vm.expectRevert(ArcStrikeShop.ZeroUsdc.selector);
        new ArcStrikeShop(MockUSDC(address(0)), treasury, owner, "u", 0);
        vm.expectRevert(ArcStrikeShop.ZeroTreasury.selector);
        new ArcStrikeShop(usdc, address(0), owner, "u", 0);
        vm.expectRevert(ArcStrikeShop.InvalidRoyalty.selector);
        new ArcStrikeShop(usdc, treasury, owner, "u", 1001);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableInvalidOwner.selector, address(0)));
        new ArcStrikeShop(usdc, treasury, address(0), "u", 0);
    }

    // ---------------------------------------------------------------- setItem
    function test_SetItem_Cosmetic() public {
        vm.expectEmit(true, false, false, true, address(shop));
        emit ArcStrikeShop.ItemSet(9, 3e6, 100, 0, true);
        vm.prank(owner);
        shop.setItem(9, 3e6, 100, 0, true);
        (uint128 price, uint32 maxSupply, uint32 minted, uint8 kind, bool active) = shop.items(9);
        assertEq(price, 3e6);
        assertEq(maxSupply, 100);
        assertEq(minted, 0);
        assertEq(kind, 0);
        assertTrue(active);
    }

    function test_SetItem_Pass() public view {
        (uint128 price,, , uint8 kind, bool active) = shop.items(PASS);
        assertEq(price, PASS_PRICE);
        assertEq(kind, 1);
        assertTrue(active);
    }

    function test_SetItem_NonOwnerReverts() public {
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        shop.setItem(9, 1e6, 1, 0, true);
    }

    function test_SetItem_InvalidPriceAndKind() public {
        vm.startPrank(owner);
        vm.expectRevert(ArcStrikeShop.InvalidPrice.selector);
        shop.setItem(9, 0, 1, 0, true);
        // cosmetic id with pass kind
        vm.expectRevert(ArcStrikeShop.InvalidKind.selector);
        shop.setItem(9, 1e6, 1, 1, true);
        // pass id with cosmetic kind
        vm.expectRevert(ArcStrikeShop.InvalidKind.selector);
        shop.setItem(1_000_005, 1e6, 1, 0, true);
        // unsupported kind
        vm.expectRevert(ArcStrikeShop.InvalidKind.selector);
        shop.setItem(9, 1e6, 1, 2, true);
        vm.stopPrank();
    }

    function test_SetItem_CannotLowerMaxSupplyBelowMinted() public {
        vm.prank(alice);
        shop.buy(COSMETIC, 4);
        vm.startPrank(owner);
        vm.expectRevert(ArcStrikeShop.SupplyBelowMinted.selector);
        shop.setItem(COSMETIC, PRICE, 3, 0, true);
        // equal to minted is allowed
        shop.setItem(COSMETIC, PRICE, 4, 0, true);
        // zero removes the cap
        shop.setItem(COSMETIC, PRICE, 0, 0, true);
        vm.stopPrank();
        (,, uint32 minted,,) = shop.items(COSMETIC);
        assertEq(minted, 4, "minted preserved");
    }

    function test_SetItem_CannotChangeKindOnceMinted() public {
        vm.prank(alice);
        shop.buy(COSMETIC, 1);
        vm.startPrank(owner);
        vm.expectRevert(); // InvalidKind (id range) or KindLocked - kind must never change
        shop.setItem(COSMETIC, PRICE, 10, 1, true);
        vm.stopPrank();
        (,,, uint8 kind,) = shop.items(COSMETIC);
        assertEq(kind, 0);

        vm.prank(alice);
        shop.buy(PASS, 1);
        vm.prank(owner);
        vm.expectRevert();
        shop.setItem(PASS, PASS_PRICE, 0, 0, true);
        (,,, uint8 pkind,) = shop.items(PASS);
        assertEq(pkind, 1);
    }

    function test_SetItem_RepriceKeepsMinted() public {
        vm.prank(alice);
        shop.buy(COSMETIC, 2);
        vm.prank(owner);
        shop.setItem(COSMETIC, 5e6, 10, 0, true);
        (uint128 price,, uint32 minted,,) = shop.items(COSMETIC);
        assertEq(price, 5e6);
        assertEq(minted, 2);
    }

    // ---------------------------------------------------------------- buy
    function test_Buy_CosmeticQtyPaysTreasuryExactly() public {
        uint256 aliceBefore = usdc.balanceOf(alice);
        vm.expectEmit(true, true, false, true, address(shop));
        emit ArcStrikeShop.Purchased(alice, COSMETIC, 3, 3 * uint256(PRICE));
        vm.prank(alice);
        shop.buy(COSMETIC, 3);

        assertEq(usdc.balanceOf(treasury), 3 * uint256(PRICE));
        assertEq(usdc.balanceOf(alice), aliceBefore - 3 * uint256(PRICE));
        assertEq(shop.balanceOf(alice, COSMETIC), 3);
        assertEq(usdc.balanceOf(address(shop)), 0);
        (,, uint32 minted,,) = shop.items(COSMETIC);
        assertEq(minted, 3);
    }

    function test_Buy_SoldOut() public {
        vm.prank(alice);
        shop.buy(COSMETIC, 6);
        vm.prank(bob);
        vm.expectRevert(ArcStrikeShop.SoldOut.selector);
        shop.buy(COSMETIC, 5);
        vm.prank(bob);
        shop.buy(COSMETIC, 4); // exactly fills
        vm.prank(bob);
        vm.expectRevert(ArcStrikeShop.SoldOut.selector);
        shop.buy(COSMETIC, 1);
    }

    function test_Buy_HugeQtyRevertsSoldOut() public {
        vm.prank(alice);
        vm.expectRevert(ArcStrikeShop.SoldOut.selector);
        shop.buy(COSMETIC, type(uint256).max);
    }

    function test_Buy_UncappedItem() public {
        vm.prank(owner);
        shop.setItem(11, 1, 0, 0, true);
        vm.prank(alice);
        shop.buy(11, 1000);
        assertEq(shop.balanceOf(alice, 11), 1000);
    }

    function test_Buy_InactiveReverts() public {
        vm.prank(owner);
        shop.setItem(COSMETIC, PRICE, 10, 0, false);
        vm.prank(alice);
        vm.expectRevert(ArcStrikeShop.ItemInactive.selector);
        shop.buy(COSMETIC, 1);
    }

    function test_Buy_UnknownItemAndZeroQty() public {
        vm.prank(alice);
        vm.expectRevert(ArcStrikeShop.ItemNotFound.selector);
        shop.buy(12345, 1);
        vm.prank(alice);
        vm.expectRevert(ArcStrikeShop.InvalidQuantity.selector);
        shop.buy(COSMETIC, 0);
    }

    function test_Buy_PassHappyPathAndHasPass() public {
        assertFalse(shop.hasPass(alice, SEASON));
        vm.prank(alice);
        shop.buy(PASS, 1);
        assertTrue(shop.hasPass(alice, SEASON));
        assertFalse(shop.hasPass(bob, SEASON));
        assertFalse(shop.hasPass(alice, SEASON + 1));
        assertEq(usdc.balanceOf(treasury), PASS_PRICE);
    }

    function test_Buy_PassTwiceReverts() public {
        vm.startPrank(alice);
        shop.buy(PASS, 1);
        vm.expectRevert(ArcStrikeShop.PassAlreadyOwned.selector);
        shop.buy(PASS, 1);
        vm.stopPrank();
    }

    function test_Buy_PassQtyMustBeOne() public {
        vm.prank(alice);
        vm.expectRevert(ArcStrikeShop.InvalidQuantity.selector);
        shop.buy(PASS, 2);
    }

    function test_Buy_PassTransferredAwayCanBeRebought() public {
        vm.startPrank(alice);
        shop.buy(PASS, 1);
        shop.safeTransferFrom(alice, bob, PASS, 1, "");
        assertFalse(shop.hasPass(alice, SEASON));
        assertTrue(shop.hasPass(bob, SEASON));
        shop.buy(PASS, 1); // allowed: eligibility is balance-based
        vm.stopPrank();
        assertTrue(shop.hasPass(alice, SEASON));
    }

    function test_Buy_BlockedTreasuryRevertsUntilReset() public {
        usdc.setBlocked(treasury, true);
        vm.prank(alice);
        vm.expectRevert();
        shop.buy(COSMETIC, 1);
        (,, uint32 minted,,) = shop.items(COSMETIC);
        assertEq(minted, 0, "failed purchase rolled back");

        address newTreasury = makeAddr("newTreasury");
        vm.prank(owner);
        shop.setTreasury(newTreasury);
        vm.prank(alice);
        shop.buy(COSMETIC, 1);
        assertEq(usdc.balanceOf(newTreasury), PRICE);
    }

    function test_Buy_InsufficientAllowanceReverts() public {
        address carol = makeAddr("carol");
        usdc.mint(carol, 100e6);
        vm.prank(carol);
        vm.expectRevert();
        shop.buy(COSMETIC, 1);
    }

    // ---------------------------------------------------------------- royalty / treasury
    function test_RoyaltyInfo_ReturnsTreasuryAndBps() public view {
        (address receiver, uint256 amount) = shop.royaltyInfo(COSMETIC, 10_000e6);
        assertEq(receiver, treasury);
        assertEq(amount, 10_000e6 * ROYALTY / 10_000);
        (receiver, amount) = shop.royaltyInfo(PASS, 1e6);
        assertEq(receiver, treasury);
        assertEq(amount, 1e6 * ROYALTY / 10_000);
    }

    function test_SetTreasury_UpdatesRoyaltyReceiver() public {
        address newTreasury = makeAddr("newTreasury");
        vm.expectEmit(true, false, false, true, address(shop));
        emit ArcStrikeShop.TreasurySet(newTreasury);
        vm.prank(owner);
        shop.setTreasury(newTreasury);

        assertEq(shop.treasury(), newTreasury);
        (address receiver, uint256 amount) = shop.royaltyInfo(COSMETIC, 1_000e6);
        assertEq(receiver, newTreasury);
        assertEq(amount, 1_000e6 * ROYALTY / 10_000);

        vm.prank(alice);
        shop.buy(COSMETIC, 1);
        assertEq(usdc.balanceOf(newTreasury), PRICE);
        assertEq(usdc.balanceOf(treasury), 0);
    }

    function test_SetTreasury_Reverts() public {
        vm.prank(owner);
        vm.expectRevert(ArcStrikeShop.ZeroTreasury.selector);
        shop.setTreasury(address(0));
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        shop.setTreasury(alice);
    }

    function test_SetRoyalty() public {
        vm.expectEmit(false, false, false, true, address(shop));
        emit ArcStrikeShop.RoyaltySet(1000);
        vm.prank(owner);
        shop.setRoyalty(1000);
        (address receiver, uint256 amount) = shop.royaltyInfo(COSMETIC, 1_000e6);
        assertEq(receiver, treasury);
        assertEq(amount, 100e6);

        vm.prank(owner);
        vm.expectRevert(ArcStrikeShop.InvalidRoyalty.selector);
        shop.setRoyalty(1001);
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        shop.setRoyalty(1);
    }

    function test_SetBaseUri() public {
        vm.expectEmit(false, false, false, true, address(shop));
        emit ArcStrikeShop.BaseUriSet("new://{id}");
        vm.prank(owner);
        shop.setBaseUri("new://{id}");
        assertEq(shop.uri(1), "new://{id}");
        vm.prank(alice);
        vm.expectRevert(abi.encodeWithSelector(Ownable.OwnableUnauthorizedAccount.selector, alice));
        shop.setBaseUri("x");
    }

    function test_SupportsInterface() public view {
        assertTrue(shop.supportsInterface(type(IERC2981).interfaceId));
        assertTrue(shop.supportsInterface(type(IERC1155).interfaceId));
    }

    function test_Ownable2Step_Transfer() public {
        vm.prank(owner);
        shop.transferOwnership(alice);
        assertEq(shop.owner(), owner);
        vm.prank(alice);
        shop.acceptOwnership();
        assertEq(shop.owner(), alice);
    }

    // ---------------------------------------------------------------- fuzz
    function testFuzz_BuyPaysTreasuryExactlyAndShopHoldsNothing(uint128 price, uint32 qty) public {
        price = uint128(bound(price, 1, 1_000e6));
        qty = uint32(bound(qty, 1, 1000));
        vm.prank(owner);
        shop.setItem(50, price, 0, 0, true);
        uint256 cost = uint256(price) * qty;
        usdc.mint(alice, cost);
        vm.prank(alice);
        usdc.approve(address(shop), cost);

        uint256 aliceBefore = usdc.balanceOf(alice);
        vm.prank(alice);
        shop.buy(50, qty);

        assertEq(usdc.balanceOf(treasury), cost);
        assertEq(usdc.balanceOf(alice), aliceBefore - cost);
        assertEq(shop.balanceOf(alice, 50), qty);
        assertEq(usdc.balanceOf(address(shop)), 0);
    }
}
