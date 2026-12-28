// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";

/// @dev Test-only 6-decimal ERC-20 with open mint and an optional blocklist on recipients.
contract MockUSDC is ERC20 {
    mapping(address => bool) public blocked;

    error BlockedRecipient(address account);

    constructor() ERC20("Mock USDC", "mUSDC") {}

    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }

    /// @dev Transfers (and mints) TO a blocked address revert, like a USDC blocklist.
    function setBlocked(address account, bool isBlocked) external {
        blocked[account] = isBlocked;
    }

    function _update(address from, address to, uint256 value) internal override {
        if (blocked[to]) revert BlockedRecipient(to);
        super._update(from, to, value);
    }
}
