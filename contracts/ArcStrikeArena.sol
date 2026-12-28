// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {MessageHashUtils} from "@openzeppelin/contracts/utils/cryptography/MessageHashUtils.sol";

/// @title Arc Strike Arena
/// @notice Permissionless USDC prize pools for fixed-window Arc Strike seasons.
/// @dev Score signatures come from the trusted referee, who can choose winners but cannot move funds.
/// The referee key must be protected. No owner or administrator exists.
/// Sponsors add to the prize but are refunded if nobody scores a positive score, or if a prize expires unclaimed.
/// The organizer fee is taken only from paid-out prizes and is withdrawable to the immutable treasury.
/// The supplied token must be standard, non-rebasing USDC; amounts use its smallest units
/// (6 decimals on Arc). Direct token donations are not credited to any season's pot.
contract ArcStrikeArena is ReentrancyGuard {
    using SafeERC20 for IERC20;

    /// @notice One paid match and its settlement flags.
    /// @param player Player entitled to submit a score and receive any refund.
    /// @param season Fixed-window season in which entry occurred.
    /// @param scored Whether the player has submitted their single score.
    /// @param refunded Whether this entry fee has been returned.
    struct Match {
        address player;
        uint64 season;
        bool scored;
        bool refunded;
    }

    /// @notice The earliest submitted highest positive score for a season.
    /// @param player Winning player, or the zero address if no positive score exists.
    /// @param score Highest accepted positive score.
    /// @param matchId Match that established this score.
    struct Best {
        address player;
        uint32 score;
        uint256 matchId;
    }

    /// @notice Maximum accepted score.
    uint32 public constant MAX_SCORE = 5000;

    /// @notice Duration after a season ends during which its winner can receive the pot.
    uint64 public constant CLAIM_WINDOW = 7 days;

    /// @notice USDC token used for entry fees and payouts.
    IERC20 public immutable usdc;

    /// @notice Entry fee in the token's smallest units.
    uint256 public immutable entryFee;

    /// @notice Duration of each season in seconds.
    uint64 public immutable seasonLength;

    /// @notice Trusted result attestor; its key must be protected.
    address public immutable referee;

    /// @notice Recipient of organizer fees.
    address public immutable treasury;

    /// @notice Organizer fee in basis points, capped at 1000 (10%).
    uint16 public immutable feeBps;

    /// @notice Organizer fees awaiting withdrawal to the treasury.
    uint256 public accruedFees;

    /// @notice Remaining unpaid sponsor prize or refund liability for each season.
    mapping(uint256 season => uint256 amount) public sponsoredPot;

    /// @notice Each sponsor's contribution; refundable only for eligible, unclaimed seasons.
    mapping(uint256 season => mapping(address sponsor => uint256 amount)) public sponsorBalance;

    /// @notice ID to be assigned to the next match; IDs start at one.
    uint256 public nextMatchId = 1;

    /// @notice Remaining unpaid prize or refund liability for each season.
    mapping(uint256 season => uint256 amount) public pot;

    /// @notice Current leader's player, score, and match ID for each season.
    mapping(uint256 season => Best leader) public best;

    /// @notice Match details by ID; nonexistent IDs return a zero-address player.
    mapping(uint256 matchId => Match details) public matches;

    /// @notice Whether the season's winning prize has already been paid.
    mapping(uint256 season => bool paid) public claimed;

    /// @notice The token address cannot be zero.
    error ZeroTokenAddress();
    /// @notice The entry fee cannot be zero.
    error ZeroEntryFee();
    /// @notice The season duration cannot be zero.
    error ZeroSeasonLength();
    /// @notice The referee address cannot be zero.
    error ZeroRefereeAddress();
    /// @notice The score signature is not valid for the trusted referee.
    error InvalidRefereeSignature();
    /// @notice The match does not exist.
    /// @param matchId Unknown match ID.
    error MatchNotFound(uint256 matchId);
    /// @notice Only the recorded player may submit this match's score.
    /// @param matchId Match being scored.
    error NotMatchPlayer(uint256 matchId);
    /// @notice A score has already been submitted for this match.
    /// @param matchId Already scored match.
    error MatchAlreadyScored(uint256 matchId);
    /// @notice This season's scoring window has closed.
    /// @param season Ended season.
    error SeasonEnded(uint256 season);
    /// @notice This season's settlement window has not opened.
    /// @param season Active or future season.
    error SeasonNotEnded(uint256 season);
    /// @notice A score exceeds MAX_SCORE.
    /// @param score Rejected score.
    error ScoreTooHigh(uint32 score);
    /// @notice A season without a positive score has no claimable winner.
    /// @param season Season without a leader.
    error NoLeader(uint256 season);
    /// @notice The season's prize has already been claimed.
    /// @param season Already paid season.
    error PrizeAlreadyClaimed(uint256 season);
    /// @notice The season's claim window has closed.
    /// @param season Season whose prize can no longer be claimed.
    error ClaimWindowClosed(uint256 season);
    /// @notice A season with a leader cannot refund entries while its claim window is open.
    /// @param season Season with a leader.
    error SeasonHasLeader(uint256 season);
    /// @notice This entry fee has already been refunded.
    /// @param matchId Already refunded match.
    error MatchAlreadyRefunded(uint256 matchId);
    /// @notice A season ID cannot fit in the match's uint64 season field.
    /// @param season Unrepresentable season ID.
    error SeasonOutOfRange(uint256 season);
    /// @notice A season's end timestamp cannot fit in uint256.
    /// @param season Invalid season ID.
    error InvalidSeason(uint256 season);
    /// @notice The token did not deliver exactly the required entry fee.
    error IncorrectEntryTransfer();

    /// @notice The treasury address cannot be zero.
    error ZeroTreasuryAddress();
    /// @notice The organizer fee cannot exceed 1000 basis points.
    error FeeTooHigh();
    /// @notice Sponsorship must target the current season or one of the next four seasons.
    error InvalidSponsorSeason(uint256 season);
    /// @notice A sponsorship amount must be positive.
    error ZeroSponsorAmount();
    /// @notice The token did not deliver exactly the sponsorship amount.
    error IncorrectSponsorTransfer();
    /// @notice The caller has no sponsorship balance to refund.
    error NoSponsorBalance(uint256 season);

    /// @notice Emitted when a sponsor adds USDC to a season's prize.
    event Sponsored(uint256 indexed season, address indexed sponsor, uint256 amount);

    /// @notice Emitted when an eligible sponsorship is returned to its sponsor.
    event SponsorRefunded(uint256 indexed season, address indexed sponsor, uint256 amount);

    /// @notice Emitted when accrued organizer fees are transferred to the treasury.
    event FeesWithdrawn(address indexed treasury, uint256 amount);

    /// @notice Emitted after a paid match is registered.
    /// @param matchId Assigned match ID.
    /// @param player Entering player.
    /// @param season Entry season.
    /// @param fee Amount added to the pot.
    event MatchEntered(uint256 indexed matchId, address indexed player, uint256 indexed season, uint256 fee);

    /// @notice Emitted for every accepted score, including zero and non-leading scores.
    /// @param matchId Scored match.
    /// @param player Scoring player.
    /// @param season Match season.
    /// @param score Accepted score.
    event ScoreSubmitted(uint256 indexed matchId, address indexed player, uint256 indexed season, uint32 score);

    /// @notice Emitted when anyone settles a winning season to its leader.
    /// @param season Settled season.
    /// @param winner Prize recipient.
    /// @param amount Combined entry and sponsor prize paid after the organizer fee.
    event PrizeClaimed(uint256 indexed season, address indexed winner, uint256 amount);

    /// @notice Emitted when an eligible season's entry fee is returned.
    /// @param matchId Refunded match.
    /// @param player Refund recipient.
    /// @param season Match season.
    /// @param amount Refunded entry fee.
    event MatchRefunded(uint256 indexed matchId, address indexed player, uint256 indexed season, uint256 amount);

    /// @notice Configures immutable token, entry fee, season duration, referee, treasury, and organizer fee.
    /// @param usdc_ USDC ERC-20; supplied explicitly rather than hardcoded.
    /// @param entryFee_ Positive entry fee in token base units.
    /// @param seasonLength_ Positive season duration in seconds.
    /// @param referee_ Nonzero trusted result attestor whose key must be protected.
    /// @param treasury_ Nonzero recipient of organizer fees.
    /// @param feeBps_ Organizer fee in basis points, at most 1000.
    constructor(
        IERC20 usdc_,
        uint256 entryFee_,
        uint64 seasonLength_,
        address referee_,
        address treasury_,
        uint16 feeBps_
    ) {
        if (address(usdc_) == address(0)) revert ZeroTokenAddress();
        if (entryFee_ == 0) revert ZeroEntryFee();
        if (seasonLength_ == 0) revert ZeroSeasonLength();
        if (referee_ == address(0)) revert ZeroRefereeAddress();
        if (treasury_ == address(0)) revert ZeroTreasuryAddress();
        if (feeBps_ > 1000) revert FeeTooHigh();
        usdc = usdc_;
        entryFee = entryFee_;
        seasonLength = seasonLength_;
        referee = referee_;
        treasury = treasury_;
        feeBps = feeBps_;
    }

    /// @notice Returns the current fixed-window season ID.
    /// @return season Current Unix timestamp divided by season duration.
    function currentSeason() public view returns (uint256 season) {
        return block.timestamp / uint256(seasonLength);
    }

    /// @notice Returns the exclusive end timestamp of a season.
    /// @param season Season ID whose end is requested.
    /// @return end Timestamp at which scoring closes and settlement opens.
    function seasonEnd(uint256 season) public view returns (uint256 end) {
        if (season == type(uint256).max) revert InvalidSeason(season);
        uint256 windows = season + 1;
        if (windows > type(uint256).max / uint256(seasonLength)) revert InvalidSeason(season);
        return windows * uint256(seasonLength);
    }

    /// @notice Returns the combined remaining entry and sponsor prize before organizer fees.
    /// @param season Season whose prize is requested.
    /// @return amount Combined remaining prize in token base units.
    function totalPrize(uint256 season) public view returns (uint256 amount) {
        return pot[season] + sponsoredPot[season];
    }

    /// @notice Adds sponsorship to the current season or one of the next four seasons.
    /// @dev The caller must approve the amount. Exact receipt prevents unfunded sponsor liabilities.
    /// Sponsor funds are accounted for separately from refundable entry fees.
    /// @param season Season receiving the sponsorship.
    /// @param amount Positive sponsorship amount in token base units.
    function sponsor(uint256 season, uint256 amount) external nonReentrant {
        uint256 current = currentSeason();
        if (season < current || season - current > 4) revert InvalidSponsorSeason(season);
        if (amount == 0) revert ZeroSponsorAmount();

        uint256 balanceBefore = usdc.balanceOf(address(this));
        usdc.safeTransferFrom(msg.sender, address(this), amount);
        uint256 balanceAfter = usdc.balanceOf(address(this));
        if (balanceAfter < balanceBefore || balanceAfter - balanceBefore != amount) {
            revert IncorrectSponsorTransfer();
        }

        sponsoredPot[season] += amount;
        sponsorBalance[season][msg.sender] += amount;
        emit Sponsored(season, msg.sender, amount);
    }

    /// @notice Pays the entry fee and registers one match in the current season.
    /// @dev The caller must first approve this contract to spend at least entryFee USDC.
    /// Exact receipt is checked so fee-on-transfer tokens cannot create unfunded pots.
    /// @return matchId Newly assigned match ID.
    function enterMatch() external nonReentrant returns (uint256 matchId) {
        uint256 season = currentSeason();
        if (season > type(uint64).max) revert SeasonOutOfRange(season);

        uint256 balanceBefore = usdc.balanceOf(address(this));
        usdc.safeTransferFrom(msg.sender, address(this), entryFee);
        uint256 balanceAfter = usdc.balanceOf(address(this));
        if (balanceAfter < balanceBefore || balanceAfter - balanceBefore != entryFee) {
            revert IncorrectEntryTransfer();
        }

        matchId = nextMatchId++;
        matches[matchId] = Match({player: msg.sender, season: uint64(season), scored: false, refunded: false});
        pot[season] += entryFee;
        emit MatchEntered(matchId, msg.sender, season, entryFee);
    }

    /// @notice Submits the player's single referee-attested score before the season ends.
    /// @dev Only strictly greater scores replace the leader: earliest submitted ties win.
    /// Zero is valid but never establishes a leader. The referee signs the Ethereum signed
    /// message hash of keccak256(abi.encode(chain ID, this contract, match ID, player, season, score)).
    /// @param matchId Match owned by the caller.
    /// @param score Referee-attested score between zero and MAX_SCORE inclusive.
    /// @param signature Referee signature binding this score to the chain, contract, match, player, and season.
    function submitScore(uint256 matchId, uint32 score, bytes calldata signature) external {
        Match storage match_ = matches[matchId];
        if (match_.player == address(0)) revert MatchNotFound(matchId);
        if (msg.sender != match_.player) revert NotMatchPlayer(matchId);
        if (match_.scored) revert MatchAlreadyScored(matchId);
        uint256 season = uint256(match_.season);
        if (block.timestamp >= seasonEnd(season)) revert SeasonEnded(season);
        if (score > MAX_SCORE) revert ScoreTooHigh(score);

        bytes32 digest = MessageHashUtils.toEthSignedMessageHash(
            keccak256(abi.encode(block.chainid, address(this), matchId, match_.player, season, score))
        );
        (address recovered, ECDSA.RecoverError recoveryError,) = ECDSA.tryRecover(digest, signature);
        if (recoveryError != ECDSA.RecoverError.NoError || recovered != referee) {
            revert InvalidRefereeSignature();
        }

        match_.scored = true;
        if (score > best[season].score) {
            best[season] = Best({player: match_.player, score: score, matchId: matchId});
        }
        emit ScoreSubmitted(matchId, match_.player, season, score);
    }

    /// @notice Lets anyone pay an ended season's combined prize, less the organizer fee, within CLAIM_WINDOW.
    /// @dev Marks claimed, clears both pots, and accrues the fee before transferring; never pays the caller
    /// unless the caller is also the leader. Seasons without a leader cannot be claimed.
    /// Claims are impossible at or after seasonEnd(season) + CLAIM_WINDOW, when unpaid entries become refundable.
    /// @param season Ended season to settle.
    function claim(uint256 season) external nonReentrant {
        uint256 end = seasonEnd(season);
        if (block.timestamp < end) revert SeasonNotEnded(season);
        if (block.timestamp >= end + CLAIM_WINDOW) revert ClaimWindowClosed(season);
        address winner = best[season].player;
        if (winner == address(0)) revert NoLeader(season);
        if (claimed[season]) revert PrizeAlreadyClaimed(season);

        uint256 prize = totalPrize(season);
        uint256 fee = prize * uint256(feeBps) / 10000;
        uint256 amount = prize - fee;
        claimed[season] = true;
        pot[season] = 0;
        sponsoredPot[season] = 0;
        accruedFees += fee;
        usdc.safeTransfer(winner, amount);
        emit PrizeClaimed(season, winner, amount);
    }

    /// @notice Lets anyone transfer all accrued organizer fees to the immutable treasury.
    /// @dev Clears the fee liability before transferring; the caller never receives the fees.
    function withdrawFees() external nonReentrant {
        uint256 amount = accruedFees;
        accruedFees = 0;
        usdc.safeTransfer(treasury, amount);
        emit FeesWithdrawn(treasury, amount);
    }

    /// @notice Returns the caller's sponsorship after a leaderless season or an unclaimed prize's deadline.
    /// @dev Claimed seasons never allow refunds. Clears the caller's balance and decreases
    /// the sponsor pot before transferring, without touching the entry pot or accrued fees.
    /// @param season Season whose sponsorship should be refunded.
    function refundSponsor(uint256 season) external nonReentrant {
        uint256 end = seasonEnd(season);
        if (block.timestamp < end) revert SeasonNotEnded(season);
        if (claimed[season]) revert PrizeAlreadyClaimed(season);
        if (best[season].player != address(0) && block.timestamp < end + CLAIM_WINDOW) {
            revert SeasonHasLeader(season);
        }
        uint256 amount = sponsorBalance[season][msg.sender];
        if (amount == 0) revert NoSponsorBalance(season);

        sponsorBalance[season][msg.sender] = 0;
        sponsoredPot[season] -= amount;
        usdc.safeTransfer(msg.sender, amount);
        emit SponsorRefunded(season, msg.sender, amount);
    }

    /// @notice Lets anyone return one entry fee after a leaderless season or an unclaimed prize's deadline.
    /// @dev Scored and unscored matches are refundable when eligible. The recipient is always
    /// the recorded player. Marks refunded and decreases the pot before transferring.
    /// Seasons with a leader allow refunds only at or after seasonEnd(season) + CLAIM_WINDOW;
    /// claimed seasons never allow refunds. Claims and refunds cannot pay from the same pot.
    /// @param matchId Match whose entry fee should be refunded.
    function refund(uint256 matchId) external nonReentrant {
        Match storage match_ = matches[matchId];
        if (match_.player == address(0)) revert MatchNotFound(matchId);
        uint256 season = uint256(match_.season);
        uint256 end = seasonEnd(season);
        if (block.timestamp < end) revert SeasonNotEnded(season);
        if (claimed[season]) revert PrizeAlreadyClaimed(season);
        if (best[season].player != address(0) && block.timestamp < end + CLAIM_WINDOW) {
            revert SeasonHasLeader(season);
        }
        if (match_.refunded) revert MatchAlreadyRefunded(matchId);

        match_.refunded = true;
        pot[season] -= entryFee;
        usdc.safeTransfer(match_.player, entryFee);
        emit MatchRefunded(matchId, match_.player, season, entryFee);
    }
}
