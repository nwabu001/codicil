// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, eaddress, euint16, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {externalEaddress, externalEuint16, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";

/// @title Codicil: a will that keeps its secrets
/// @notice An owner escrows confidential tokens and names heirs and shares, all encrypted. If the owner
/// stops checking in, anyone may give public notice and, after a grace period, open the will.
/// @dev Claiming is open to every address. The caller is compared with every encrypted heir slot and is
/// always sent an encrypted amount, which is zero for a stranger. Nothing on-chain separates the two.
///
/// Every will has exactly SLOTS slots, so the number of heirs is not visible either. Slot 0 is the
/// residuary heir, who receives whatever the other slots do not, so rounding dust and unassigned
/// shares always have an owner.
contract Codicil is ZamaMultiChainConfig, ReentrancyGuard {
    enum Status {
        None,
        Active,
        Open
    }

    struct Will {
        Status status;
        uint64 lastSeen;
        uint64 noticeAt;
        uint32 interval;
        uint32 grace;
        euint64 estate;
    }

    uint256 public constant SLOTS = 6;
    uint16 public constant BPS = 10_000;
    uint32 public constant MAX_PERIOD = 3650 days;

    /// @notice The one confidential token this contract holds.
    IERC7984 public immutable token;
    /// @notice Shortest check-in interval and grace period allowed on this deployment.
    uint32 public immutable minPeriod;

    mapping(address owner => Will) private _wills;
    mapping(address owner => eaddress[SLOTS]) private _heirs;
    /// @dev Basis points for slots 1 to 5, stored at index slot - 1. Slot 0 takes the residue.
    mapping(address owner => euint16[SLOTS - 1]) private _shares;
    mapping(address owner => euint64[SLOTS]) private _legacies;

    event WillSealed(address indexed owner, uint32 interval, uint32 grace);
    event WillAmended(address indexed owner);
    event WillRevoked(address indexed owner);
    event Deposited(address indexed owner, euint64 amount);
    event Withdrawn(address indexed owner, euint64 amount);
    event CheckedIn(address indexed owner);
    event NoticeGiven(address indexed owner, address indexed by, uint64 opensAt);
    event WillOpened(address indexed owner, address indexed by);
    event Claimed(address indexed owner, address indexed claimant, euint64 amount);

    error WillExists();
    error NotActive();
    error NotOpen();
    error BadPeriod();
    error OwnerStillPresent(uint256 until);
    error NoticeAlreadyGiven();
    error NoticeNotGiven();
    error GraceNotOver(uint256 until);

    modifier onlyActive(address owner) {
        require(_wills[owner].status == Status.Active, NotActive());
        _;
    }

    constructor(IERC7984 token_, uint32 minPeriod_) {
        token = token_;
        minPeriod = minPeriod_;
    }

    // ------------------------------------------------------------------ owner

    /// @notice Seal a will. `heirs[0]` is the residuary heir. Fill unused slots with the zero address
    /// and a zero share: once encrypted they look like any other slot.
    function seal(
        uint32 interval,
        uint32 grace,
        externalEaddress[SLOTS] calldata heirs,
        externalEuint16[SLOTS - 1] calldata shares,
        bytes calldata proof
    ) external {
        Will storage will = _wills[msg.sender];
        require(will.status == Status.None, WillExists());
        require(
            interval >= minPeriod && grace >= minPeriod && interval <= MAX_PERIOD && grace <= MAX_PERIOD, BadPeriod()
        );

        will.status = Status.Active;
        will.interval = interval;
        will.grace = grace;
        _setEstate(will, msg.sender, FHE.asEuint64(0));
        _touch(will);
        _writeTerms(heirs, shares, proof);
        emit WillSealed(msg.sender, interval, grace);
    }

    /// @notice Replace every heir and share. Observers learn that the will changed, not how.
    function amend(
        externalEaddress[SLOTS] calldata heirs,
        externalEuint16[SLOTS - 1] calldata shares,
        bytes calldata proof
    ) external onlyActive(msg.sender) {
        _touch(_wills[msg.sender]);
        _writeTerms(heirs, shares, proof);
        emit WillAmended(msg.sender);
    }

    /// @notice Prove you are still here. Cancels any notice in progress.
    function checkIn() external onlyActive(msg.sender) {
        _touch(_wills[msg.sender]);
        emit CheckedIn(msg.sender);
    }

    /// @notice Add to the estate. This contract must be the caller's operator on `token`.
    function deposit(externalEuint64 encryptedAmount, bytes calldata proof)
        external
        nonReentrant
        onlyActive(msg.sender)
    {
        Will storage will = _wills[msg.sender];
        euint64 requested = FHE.fromExternal(encryptedAmount, proof);
        FHE.allowTransient(requested, address(token));
        // An unaffordable transfer moves an encrypted zero, so credit what moved, never what was asked.
        euint64 moved = token.confidentialTransferFrom(msg.sender, address(this), requested);

        _touch(will);
        _setEstate(will, msg.sender, FHE.add(will.estate, moved));
        emit Deposited(msg.sender, moved);
    }

    /// @notice Take back up to `encryptedAmount`. Asking for more than the estate returns all of it.
    function withdraw(externalEuint64 encryptedAmount, bytes calldata proof)
        external
        nonReentrant
        onlyActive(msg.sender)
    {
        Will storage will = _wills[msg.sender];
        euint64 amount = FHE.min(FHE.fromExternal(encryptedAmount, proof), will.estate);

        _touch(will);
        _setEstate(will, msg.sender, FHE.sub(will.estate, amount));
        _pay(msg.sender, amount);
        emit Withdrawn(msg.sender, amount);
    }

    /// @notice Tear up the will and return the whole estate.
    function revoke() external nonReentrant onlyActive(msg.sender) {
        euint64 amount = _wills[msg.sender].estate;
        delete _wills[msg.sender];
        delete _heirs[msg.sender];
        delete _shares[msg.sender];

        _pay(msg.sender, amount);
        emit WillRevoked(msg.sender);
    }

    // ----------------------------------------------------------------- anyone

    /// @notice Give public notice once the owner has missed a check-in. The owner can still cancel it.
    function giveNotice(address owner) external onlyActive(owner) {
        Will storage will = _wills[owner];
        require(will.noticeAt == 0, NoticeAlreadyGiven());
        uint256 due = uint256(will.lastSeen) + will.interval;
        require(block.timestamp > due, OwnerStillPresent(due));

        will.noticeAt = uint64(block.timestamp);
        emit NoticeGiven(owner, msg.sender, uint64(block.timestamp) + will.grace);
    }

    /// @notice Open the will after the grace period. Final: each slot's legacy is fixed here, encrypted.
    function open(address owner) external onlyActive(owner) {
        Will storage will = _wills[owner];
        require(will.noticeAt != 0, NoticeNotGiven());
        uint256 ends = uint256(will.noticeAt) + will.grace;
        require(block.timestamp > ends, GraceNotOver(ends));

        will.status = Status.Open;
        euint64 estate = will.estate;
        euint64 assigned = FHE.asEuint64(0);
        for (uint256 slot = 1; slot < SLOTS; ++slot) {
            // Shares were clamped to a total of BPS when written, so `assigned` cannot exceed `estate`.
            euint64 legacy = FHE.mulDiv(estate, FHE.asEuint64(_shares[owner][slot - 1]), uint64(BPS));
            assigned = FHE.add(assigned, legacy);
            _legacies[owner][slot] = legacy;
            FHE.allowThis(legacy);
        }
        euint64 residue = FHE.sub(estate, assigned);
        _legacies[owner][0] = residue;
        FHE.allowThis(residue);
        emit WillOpened(owner, msg.sender);
    }

    /// @notice Ask an open will for your legacy. Every caller is sent an encrypted amount that only
    /// they can read. For anyone not named, and for a second claim, that amount is zero.
    function claim(address owner) external nonReentrant {
        require(_wills[owner].status == Status.Open, NotOpen());
        euint64 zero = FHE.asEuint64(0);
        euint64 payout = zero;
        for (uint256 slot; slot < SLOTS; ++slot) {
            ebool named = FHE.eq(_heirs[owner][slot], msg.sender);
            euint64 legacy = _legacies[owner][slot];
            payout = FHE.add(payout, FHE.select(named, legacy, zero));
            euint64 left = FHE.select(named, zero, legacy);
            _legacies[owner][slot] = left;
            FHE.allowThis(left);
        }
        _pay(msg.sender, payout);
        emit Claimed(owner, msg.sender, payout);
    }

    // ------------------------------------------------------------------ views

    function willOf(address owner) external view returns (Will memory) {
        return _wills[owner];
    }

    /// @notice Encrypted terms. Only the owner can decrypt them.
    function termsOf(address owner) external view returns (eaddress[SLOTS] memory, euint16[SLOTS - 1] memory) {
        return (_heirs[owner], _shares[owner]);
    }

    // --------------------------------------------------------------- internal

    function _touch(Will storage will) private {
        will.lastSeen = uint64(block.timestamp);
        will.noticeAt = 0;
    }

    function _setEstate(Will storage will, address owner, euint64 value) private {
        will.estate = value;
        FHE.allowThis(value);
        FHE.allow(value, owner);
    }

    /// @dev Clamps shares so they never total more than BPS. Slots are served in order.
    function _writeTerms(
        externalEaddress[SLOTS] calldata heirs,
        externalEuint16[SLOTS - 1] calldata shares,
        bytes calldata proof
    ) private {
        for (uint256 i; i < SLOTS; ++i) {
            eaddress heir = FHE.fromExternal(heirs[i], proof);
            _heirs[msg.sender][i] = heir;
            FHE.allowThis(heir);
            FHE.allow(heir, msg.sender);
        }
        euint16 left = FHE.asEuint16(BPS);
        for (uint256 i; i < SLOTS - 1; ++i) {
            euint16 share = FHE.min(FHE.fromExternal(shares[i], proof), left);
            left = FHE.sub(left, share);
            _shares[msg.sender][i] = share;
            FHE.allowThis(share);
            FHE.allow(share, msg.sender);
        }
    }

    function _pay(address to, euint64 amount) private {
        FHE.allowThis(amount);
        FHE.allow(amount, to);
        FHE.allowTransient(amount, address(token));
        token.confidentialTransfer(to, amount);
    }
}
