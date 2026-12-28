// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title Arc Strike Wagers
/// @notice USDC escrow for player-versus-player rooms with referee-attested results.
/// @dev The referee is trusted to pick winners; protect its signing key. Wagering real
/// money may be regulated. Use standard, non-rebasing, six-decimal USDC only.
/// Accounted liabilities are open/locked stakes, unclaimed cancelled-room refunds,
/// and accruedRake. Token balance equals those liabilities absent unsolicited token
/// transfers; donations create surplus, not withdrawable rake. No administrator or
/// surplus-withdrawal mechanism exists. USDC issuer restrictions can prevent a given
/// recipient's payment, but refunds are independent and never loop over recipients.
contract ArcStrikeWagers is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice Room states: 0 none, 1 open, 2 locked, 3 settled, 4 cancelled.
    struct Room {
        uint96 stake;
        uint8 maxPlayers;
        uint8 count;
        uint8 state;
        uint64 joinDeadline;
        uint64 lockedAt;
        address[] players;
    }

    /// @notice Minimum stake: 0.1 USDC in six-decimal base units.
    uint96 public constant minStake = 100_000;
    /// @notice Escrow token; must be standard USDC.
    IERC20 public immutable usdc;
    /// @notice Trusted ECDSA result signer.
    address public immutable referee;
    /// @notice Sole recipient of accrued rake.
    address public immutable treasury;
    /// @notice Rake in basis points, capped at 1000 (10%).
    uint16 public immutable rakeBps;
    /// @notice Maximum stake per player in token base units.
    uint96 public immutable maxStake;
    /// @notice Seconds from creation until permissionless open-room cancellation.
    uint64 public immutable joinWindow;
    /// @notice Seconds from locking until permissionless locked-room cancellation.
    uint64 public immutable settleWindow;
    /// @notice Earned fees, excluding all user escrow and refund liabilities.
    uint256 public accruedRake;

    /// @notice Persistent room records; IDs cannot be reused, even after cancellation.
    mapping(bytes32 => Room) public rooms;
    /// @notice Current participants; leaving an open room clears membership.
    mapping(bytes32 => mapping(address => bool)) public isPlayer;
    /// @notice Whether a cancelled room's participant has already received a refund.
    mapping(bytes32 => mapping(address => bool)) public refundClaimed;

    error ZeroAddress();
    error ZeroWindow();
    error ZeroMaxStake();
    error ExcessiveRake();
    error RoomAlreadyUsed();
    error InvalidStake();
    error InvalidPlayerLimit();
    error RoomNotOpen();
    error RoomNotLocked();
    error RoomNotCancelled();
    error JoinWindowClosed();
    error AlreadyPlayer();
    error NotPlayer();
    error RoomFull();
    error InvalidSignature();
    error InvalidWinner();
    error CancellationUnavailable();
    error AlreadyRefunded();
    error TimestampOutOfRange();
    error IncorrectStakeTransfer();

    event RoomCreated(bytes32 indexed roomId, address indexed creator, bytes32 salt, uint96 stake, uint8 maxPlayers, uint64 joinDeadline);
    event PlayerJoined(bytes32 indexed roomId, address indexed player);
    event RoomLocked(bytes32 indexed roomId, uint64 lockedAt);
    event PlayerLeft(bytes32 indexed roomId, address indexed player);
    /// @notice A zero winner denotes a draw with independent refunds and zero rake.
    event RoomSettled(bytes32 indexed roomId, address indexed winner, uint256 payout, uint256 rake);
    event RoomCancelled(bytes32 indexed roomId);
    event RefundClaimed(bytes32 indexed roomId, address indexed player, uint256 amount);
    event RakeWithdrawn(address indexed treasury, uint256 amount);

    /// @notice Sets immutable escrow parameters; no privileged reconfiguration exists.
    /// @param usdc_ Standard six-decimal USDC token.
    /// @param referee_ Trusted signer of room results.
    /// @param treasury_ Recipient of earned rake only.
    /// @param rakeBps_ Fee rate, at most 1000 basis points.
    /// @param maxStake_ Nonzero upper stake bound in USDC base units.
    /// @param joinWindow_ Nonzero joining duration in seconds.
    /// @param settleWindow_ Nonzero duration before locked-room cancellation is available.
    constructor(
        IERC20 usdc_,
        address referee_,
        address treasury_,
        uint16 rakeBps_,
        uint96 maxStake_,
        uint64 joinWindow_,
        uint64 settleWindow_
    ) {
        if (address(usdc_) == address(0) || referee_ == address(0) || treasury_ == address(0)) revert ZeroAddress();
        if (joinWindow_ == 0 || settleWindow_ == 0) revert ZeroWindow();
        if (maxStake_ == 0) revert ZeroMaxStake();
        if (rakeBps_ > 1000) revert ExcessiveRake();
        usdc = usdc_;
        referee = referee_;
        treasury = treasury_;
        rakeBps = rakeBps_;
        maxStake = maxStake_;
        joinWindow = joinWindow_;
        settleWindow = settleWindow_;
    }

    /// @notice Returns the room ID derived from a creator and salt.
    /// @dev Clients and the referee must use this derived roomId, not the salt,
    /// for join, settle (including signed results), refunds, and all other room operations.
    function roomIdFor(address creator, bytes32 salt) public pure returns (bytes32) {
        return keccak256(abi.encode(creator, salt));
    }

    /// @notice Creates an unused creator-namespaced room and escrows the caller's first stake.
    /// @dev Caller must approve this contract to spend stake USDC first.
    /// @param salt Creator-specific salt used to derive the room ID.
    /// @param stake Stake per player in USDC base units.
    /// @param maxPlayers Maximum number of players in the room.
    /// @return roomId Derived ID from roomIdFor(msg.sender, salt); clients and the referee
    /// must use this ID for join, settle (including signed results), and refunds.
    function createRoom(bytes32 salt, uint96 stake, uint8 maxPlayers) external nonReentrant returns (bytes32 roomId) {
        roomId = roomIdFor(msg.sender, salt);
        Room storage r = rooms[roomId];
        if (r.state != 0) revert RoomAlreadyUsed();
        if (stake < minStake || stake > maxStake) revert InvalidStake();
        if (maxPlayers < 2 || maxPlayers > 8) revert InvalidPlayerLimit();
        uint64 deadline = _timestamp64(block.timestamp + uint256(joinWindow));
        r.stake = stake;
        r.maxPlayers = maxPlayers;
        r.count = 1;
        r.state = 1;
        r.joinDeadline = deadline;
        r.players.push(msg.sender);
        isPlayer[roomId][msg.sender] = true;
        _pullStake(stake);
        emit RoomCreated(roomId, msg.sender, salt, stake, maxPlayers, deadline);
        emit PlayerJoined(roomId, msg.sender);
    }

    /// @notice Joins an open room before its deadline; the final entrant locks it.
    /// @dev Caller must approve this contract to spend the room's stake first.
    function join(bytes32 roomId) external nonReentrant {
        Room storage r = rooms[roomId];
        if (r.state != 1) revert RoomNotOpen();
        if (block.timestamp >= r.joinDeadline) revert JoinWindowClosed();
        if (isPlayer[roomId][msg.sender]) revert AlreadyPlayer();
        if (r.count >= r.maxPlayers) revert RoomFull();
        isPlayer[roomId][msg.sender] = true;
        r.players.push(msg.sender);
        r.count++;
        bool locked = r.count == r.maxPlayers;
        if (locked) {
            r.state = 2;
            r.lockedAt = _timestamp64(block.timestamp);
        }
        _pullStake(r.stake);
        emit PlayerJoined(roomId, msg.sender);
        if (locked) emit RoomLocked(roomId, r.lockedAt);
    }

    /// @notice Leaves an open room and immediately returns the caller's stake.
    /// @dev Allowed even after the join deadline until someone cancels the room.
    function leave(bytes32 roomId) external nonReentrant {
        Room storage r = rooms[roomId];
        if (r.state != 1) revert RoomNotOpen();
        if (!isPlayer[roomId][msg.sender]) revert NotPlayer();
        uint256 length = r.players.length;
        for (uint256 i; i < length; ++i) {
            if (r.players[i] == msg.sender) {
                r.players[i] = r.players[length - 1];
                r.players.pop();
                break;
            }
        }
        isPlayer[roomId][msg.sender] = false;
        r.count--;
        if (r.count == 0) r.state = 4;
        usdc.safeTransfer(msg.sender, r.stake);
        emit PlayerLeft(roomId, msg.sender);
        if (r.count == 0) emit RoomCancelled(roomId);
    }

    /// @notice Submits a referee result, paying a winner or enabling draw refunds.
    /// @dev Anyone may relay. Sign the Ethereum signed message hash of
    /// keccak256(abi.encode(block.chainid, address(this), roomId, winner)).
    /// IDs are never reused, preventing replay across rooms, chains, or contracts.
    /// After the timeout, settlement remains possible until cancellation wins the race.
    /// A blocked winner's failed transfer reverts settlement; timeout cancellation
    /// remains available. A draw charges no rake and performs no token transfers.
    function settle(bytes32 roomId, address winner, bytes calldata signature) external nonReentrant {
        Room storage r = rooms[roomId];
        if (r.state != 2) revert RoomNotLocked();
        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode(block.chainid, address(this), roomId, winner))
        );
        (address recovered, ECDSA.RecoverError recoveryError,) = ECDSA.tryRecover(digest, signature);
        if (recoveryError != ECDSA.RecoverError.NoError || recovered != referee) revert InvalidSignature();
        if (winner == address(0)) {
            r.state = 4;
            emit RoomSettled(roomId, address(0), 0, 0);
            emit RoomCancelled(roomId);
            return;
        }
        if (!isPlayer[roomId][winner]) revert InvalidWinner();
        r.state = 3;
        uint256 pot = uint256(r.stake) * uint256(r.count);
        uint256 rake = pot * uint256(rakeBps) / 10_000;
        accruedRake += rake;
        uint256 payout = pot - rake;
        usdc.safeTransfer(winner, payout);
        emit RoomSettled(roomId, winner, payout, rake);
    }

    /// @notice Cancels an expired open room or timed-out locked room without transfers.
    /// @dev Anyone may call; participants recover their stakes individually.
    function cancel(bytes32 roomId) external {
        Room storage r = rooms[roomId];
        bool expiredOpen = r.state == 1 && block.timestamp >= uint256(r.joinDeadline);
        bool expiredLocked = r.state == 2 && block.timestamp >= uint256(r.lockedAt) + uint256(settleWindow);
        if (!expiredOpen && !expiredLocked) revert CancellationUnavailable();
        r.state = 4;
        emit RoomCancelled(roomId);
    }

    /// @notice Claims only the caller's stake from a cancelled room, once.
    /// @dev Marks claimed before transferring; a failed transfer affects no other player.
    function claimRefund(bytes32 roomId) external nonReentrant {
        Room storage r = rooms[roomId];
        if (r.state != 4) revert RoomNotCancelled();
        if (!isPlayer[roomId][msg.sender]) revert NotPlayer();
        if (refundClaimed[roomId][msg.sender]) revert AlreadyRefunded();
        refundClaimed[roomId][msg.sender] = true;
        usdc.safeTransfer(msg.sender, r.stake);
        emit RefundClaimed(roomId, msg.sender, r.stake);
    }

    /// @notice Sends all earned rake to the immutable treasury; anyone may trigger it.
    /// @dev Clears the accrual before transferring. Never spends user liabilities.
    function withdrawRake() external nonReentrant {
        uint256 amount = accruedRake;
        accruedRake = 0;
        if (amount != 0) usdc.safeTransfer(treasury, amount);
        emit RakeWithdrawn(treasury, amount);
    }

    /// @notice Returns current participants; order may change when a player leaves.
    function getPlayers(bytes32 roomId) external view returns (address[] memory) {
        return rooms[roomId].players;
    }

    /// @notice Returns room metadata without its dynamic participant array.
    function room(bytes32 roomId) external view returns (
        uint96 stake,
        uint8 maxPlayers,
        uint8 count,
        uint8 state,
        uint64 joinDeadline,
        uint64 lockedAt
    ) {
        Room storage r = rooms[roomId];
        return (r.stake, r.maxPlayers, r.count, r.state, r.joinDeadline, r.lockedAt);
    }

    /// @dev Requires exact receipt, preventing fee-on-transfer deposits from creating debt.
    function _pullStake(uint96 stake) private {
        uint256 beforeBalance = usdc.balanceOf(address(this));
        usdc.safeTransferFrom(msg.sender, address(this), stake);
        uint256 afterBalance = usdc.balanceOf(address(this));
        if (afterBalance < beforeBalance || afterBalance - beforeBalance != stake) revert IncorrectStakeTransfer();
    }

    /// @dev Rejects timestamps that would otherwise truncate when stored.
    function _timestamp64(uint256 timestamp) private pure returns (uint64) {
        if (timestamp > type(uint64).max) revert TimestampOutOfRange();
        return uint64(timestamp);
    }
}
