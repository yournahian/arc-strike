// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC1155} from "@openzeppelin/contracts/token/ERC1155/ERC1155.sol";
import {ERC2981} from "@openzeppelin/contracts/token/common/ERC2981.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";
import {Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";

/// @title Arc Strike Shop
/// @notice USDC cosmetics and transferable season passes with ERC-2981 royalty information.
/// @dev Supply and prices are owner-configured. USDC must be a standard 6-decimal token.
/// The treasury address must be an address the operator controls. If the treasury is
/// USDC-blocklisted, purchases revert until the owner calls setTreasury.
/// Purchases pay the treasury directly; there is no withdrawal function. Unsolicited
/// token transfers are not recoverable. ERC-2981 signals royalties but does not enforce them.
contract ArcStrikeShop is ERC1155, ERC2981, Ownable2Step, ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Catalogue configuration and lifetime issuance for one token ID.
    /// @param price Unit price in USDC base units (6 decimals); zero denotes a nonexistent item.
    /// @param maxSupply Lifetime issuance cap; zero means no configured cap.
    /// @param minted Lifetime units minted, limited by the uint32 counter even without a configured cap.
    /// @param kind Zero for cosmetics, one for season passes.
    /// @param active Whether purchases are enabled.
    struct Item {
        uint128 price;
        uint32 maxSupply;
        uint32 minted;
        uint8 kind;
        bool active;
    }

    /// @notice First season-pass token ID; season N uses PASS_BASE + N.
    uint256 public constant PASS_BASE = 1_000_000;

    /// @notice Immutable USDC payment token, expected to use 6 decimals.
    IERC20 public immutable usdc;

    /// @notice Operator-controlled recipient of purchase proceeds and default royalties.
    address public treasury;

    /// @notice Default royalty rate in basis points, never greater than 1,000.
    uint96 public royaltyBps;

    /// @notice Item configurations and lifetime issuance by token ID.
    mapping(uint256 => Item) public items;

    /// @notice The payment-token address cannot be zero.
    error ZeroUsdc();
    /// @notice The treasury address cannot be zero.
    error ZeroTreasury();
    /// @notice The royalty rate exceeds 1,000 basis points.
    error InvalidRoyalty();
    /// @notice Catalogue prices must be positive.
    error InvalidPrice();
    /// @notice The kind is unsupported or does not match the token ID range.
    error InvalidKind();
    /// @notice A configured supply cap cannot be below lifetime issuance.
    error SupplyBelowMinted();
    /// @notice An already-minted item's kind cannot change.
    error KindLocked();
    /// @notice The requested item has not been configured.
    error ItemNotFound();
    /// @notice The requested item is not available for purchase.
    error ItemInactive();
    /// @notice Quantity must be positive, and a pass purchase must be exactly one unit.
    error InvalidQuantity();
    /// @notice The buyer already holds the requested season pass.
    error PassAlreadyOwned();
    /// @notice The purchase exceeds the configured supply cap or the uint32 issuance capacity.
    error SoldOut();

    /// @notice Emitted when an item is configured, preserving its lifetime minted count.
    /// @param id Token ID being configured.
    /// @param price Unit price in USDC base units.
    /// @param maxSupply Supply cap, or zero for no configured cap.
    /// @param kind Zero for cosmetic, one for pass.
    /// @param active Whether purchasing is enabled.
    event ItemSet(uint256 indexed id, uint128 price, uint32 maxSupply, uint8 kind, bool active);

    /// @notice Emitted after payment and successful ERC-1155 mint acceptance.
    /// @param buyer Purchaser and mint recipient.
    /// @param id Purchased token ID.
    /// @param qty Units purchased.
    /// @param paid Total USDC base units paid directly to the treasury.
    event Purchased(address indexed buyer, uint256 indexed id, uint256 qty, uint256 paid);

    /// @notice Emitted when the proceeds and royalty recipient changes.
    /// @param treasury New operator-controlled treasury address.
    event TreasurySet(address indexed treasury);

    /// @notice Emitted when the shared metadata URI changes.
    /// @param baseUri New metadata URI template.
    event BaseUriSet(string baseUri);

    /// @notice Emitted when the default royalty rate changes.
    /// @param bps New royalty rate in basis points.
    event RoyaltySet(uint96 bps);

    /// @notice Initializes the payment token, owner, metadata, treasury, and default royalty.
    /// @dev A zero owner reverts with OpenZeppelin's OwnableInvalidOwner custom error.
    /// The treasury must be controlled by the operator. A USDC-blocklisted treasury
    /// causes purchases to revert until the owner calls setTreasury.
    /// @param usdc_ Nonzero standard 6-decimal USDC token.
    /// @param treasury_ Nonzero recipient of proceeds and default royalties.
    /// @param owner_ Nonzero initial owner; later ownership transfers require acceptance.
    /// @param baseUri_ Shared ERC-1155 URI template, normally containing the {id} placeholder.
    /// @param royaltyBps_ Default royalty rate, at most 1,000 basis points (10%).
    constructor(IERC20 usdc_, address treasury_, address owner_, string memory baseUri_, uint96 royaltyBps_)
        ERC1155(baseUri_)
        Ownable(owner_)
    {
        if (address(usdc_) == address(0)) revert ZeroUsdc();
        if (treasury_ == address(0)) revert ZeroTreasury();
        if (royaltyBps_ > 1000) revert InvalidRoyalty();

        usdc = usdc_;
        treasury = treasury_;
        royaltyBps = royaltyBps_;
        _setDefaultRoyalty(treasury_, royaltyBps_);
    }

    /// @notice Creates or updates an item without resetting lifetime issuance.
    /// @dev Cosmetics use IDs below PASS_BASE; passes use IDs at or above PASS_BASE.
    /// Zero maxSupply removes the configured cap, but minted remains a uint32 counter.
    /// @param id Token ID to configure.
    /// @param price Positive price in USDC base units.
    /// @param maxSupply Lifetime cap, or zero for no configured cap.
    /// @param kind Zero for cosmetic, one for pass, matching the ID range.
    /// @param active Whether purchases should be enabled.
    function setItem(uint256 id, uint128 price, uint32 maxSupply, uint8 kind, bool active) external onlyOwner {
        if (price == 0) revert InvalidPrice();
        if (kind > 1 || (id < PASS_BASE ? kind != 0 : kind != 1)) revert InvalidKind();

        Item storage item = items[id];
        if (maxSupply != 0 && maxSupply < item.minted) revert SupplyBelowMinted();
        if (item.minted > 0 && kind != item.kind) revert KindLocked();

        item.price = price;
        item.maxSupply = maxSupply;
        item.kind = kind;
        item.active = active;
        emit ItemSet(id, price, maxSupply, kind, active);
    }

    /// @notice Pays the treasury directly in USDC and mints the purchased units to the caller.
    /// @dev Approve this contract to spend price * qty before buying. Issuance is updated
    /// before the external USDC transfer and ERC-1155 receiver callback; any failure rolls
    /// back the entire purchase. Pass eligibility uses current balance, not purchase history.
    /// Passes remain transferable through the standard ERC-1155 transfer functions.
    /// @param id Active catalogue token ID.
    /// @param qty Positive unit count; must be one for a season pass.
    function buy(uint256 id, uint256 qty) external nonReentrant {
        Item storage item = items[id];
        if (item.price == 0) revert ItemNotFound();
        if (!item.active) revert ItemInactive();
        if (qty == 0) revert InvalidQuantity();
        if (item.kind == 1) {
            if (qty != 1) revert InvalidQuantity();
            if (balanceOf(msg.sender, id) != 0) revert PassAlreadyOwned();
        }

        uint256 minted = uint256(item.minted);
        // Validate representability before addition so even extreme quantities revert SoldOut.
        if (qty > uint256(type(uint32).max) - minted) revert SoldOut();
        uint256 newMinted = minted + qty;
        if (item.maxSupply != 0 && newMinted > uint256(item.maxSupply)) revert SoldOut();
        uint256 paid = uint256(item.price) * qty;

        item.minted = uint32(newMinted);
        usdc.safeTransferFrom(msg.sender, treasury, paid);
        _mint(msg.sender, id, qty, "");
        emit Purchased(msg.sender, id, qty, paid);
    }

    /// @notice Reports whether an account currently holds a pass for a season.
    /// @dev Uses the current transferable balance, not historical purchases.
    /// Checked arithmetic rejects seasons whose derived ID would overflow uint256.
    /// @param account Account whose pass balance is queried.
    /// @param season Season number mapped to PASS_BASE + season.
    /// @return Whether the account's balance for that pass is positive.
    function hasPass(address account, uint256 season) external view returns (bool) {
        return balanceOf(account, PASS_BASE + season) > 0;
    }

    /// @notice Changes the recipient of purchase proceeds and default royalties.
    /// @dev The new treasury must be an address the operator controls. If it is
    /// USDC-blocklisted, purchases revert until the owner calls setTreasury again.
    /// @param treasury_ Nonzero new treasury address.
    function setTreasury(address treasury_) external onlyOwner {
        if (treasury_ == address(0)) revert ZeroTreasury();
        treasury = treasury_;
        _setDefaultRoyalty(treasury_, royaltyBps);
        emit TreasurySet(treasury_);
    }

    /// @notice Updates the shared ERC-1155 metadata URI without changing URI substitution semantics.
    /// @param baseUri_ New URI template, normally containing the {id} placeholder.
    function setBaseUri(string memory baseUri_) external onlyOwner {
        _setURI(baseUri_);
        emit BaseUriSet(baseUri_);
    }

    /// @notice Sets the default ERC-2981 royalty rate while retaining the treasury receiver.
    /// @param bps New rate, at most 1,000 basis points (10%).
    function setRoyalty(uint96 bps) external onlyOwner {
        if (bps > 1000) revert InvalidRoyalty();
        royaltyBps = bps;
        _setDefaultRoyalty(treasury, bps);
        emit RoyaltySet(bps);
    }

    /// @notice Reports support for ERC-1155, metadata, ERC-2981, and ERC-165 interfaces.
    /// @param interfaceId Interface identifier to query.
    /// @return Whether the interface is supported.
    function supportsInterface(bytes4 interfaceId) public view override(ERC1155, ERC2981) returns (bool) {
        return super.supportsInterface(interfaceId);
    }
}
