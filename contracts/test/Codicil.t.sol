// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Vm} from "forge-std/Vm.sol";
import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";
import {euint64, euint16, eaddress} from "@fhevm/solidity/lib/FHE.sol";
import {externalEaddress, externalEuint16, externalEuint64} from "encrypted-types/EncryptedTypes.sol";
import {TypedValue} from "@fhevm/forge/TypedValue.sol";
import {EncryptedInput} from "@fhevm/forge/LibEncryptedInput.sol";
import {FhevmHCUMeter} from "@fhevm/forge/IFhevm.sol";
import {Codicil} from "../src/Codicil.sol";
import {MockToken} from "./MockToken.sol";

contract CodicilTest is TestFhevm {
    uint32 constant INTERVAL = 90 days;
    uint32 constant GRACE = 14 days;
    uint64 constant FUNDS = 1_000_000e6;

    Codicil codicil;
    MockToken token;
    Account ada;
    Account ben;
    Account chi;
    Account dee;
    Account eve;

    function setUp() public override {
        super.setUp();
        token = new MockToken();
        codicil = new Codicil(token, 1 days);
        ada = makeAccount("ada");
        ben = makeAccount("ben");
        chi = makeAccount("chi");
        dee = makeAccount("dee");
        eve = makeAccount("eve");
        token.mint(ada.addr, FUNDS);
        vm.prank(ada.addr);
        token.setOperator(address(codicil), type(uint48).max);
    }

    // ---------------------------------------------------------------- helpers

    function _terms(address who, address[6] memory h, uint16[5] memory s)
        internal
        returns (externalEaddress[6] memory heirs, externalEuint16[5] memory shares, bytes memory proof)
    {
        TypedValue[] memory v = new TypedValue[](11);
        for (uint256 i; i < 6; ++i) v[i] = tvAddress(h[i]);
        for (uint256 i; i < 5; ++i) v[6 + i] = tvUint16(s[i]);
        EncryptedInput memory input = encryptValues(v, address(codicil), who);
        bytes32[] memory out = input._h;
        proof = input._ip;
        for (uint256 i; i < 6; ++i) heirs[i] = externalEaddress.wrap(out[i]);
        for (uint256 i; i < 5; ++i) shares[i] = externalEuint16.wrap(out[6 + i]);
    }

    function _seal(address[6] memory h, uint16[5] memory s) internal {
        (externalEaddress[6] memory a, externalEuint16[5] memory b, bytes memory p) = _terms(ada.addr, h, s);
        vm.prank(ada.addr);
        codicil.seal(INTERVAL, GRACE, a, b, p);
    }

    /// Ben 50%, Chi 30%, Dee the residue.
    function _sealDefault() internal {
        _seal([dee.addr, ben.addr, chi.addr, address(0), address(0), address(0)], [uint16(5000), 3000, 0, 0, 0]);
    }

    function _deposit(uint64 amount) internal {
        (externalEuint64 a, bytes memory p) = encryptUint64(amount, address(codicil), ada.addr);
        vm.prank(ada.addr);
        codicil.deposit(a, p);
    }

    function _open() internal {
        vm.warp(block.timestamp + INTERVAL + 1);
        codicil.giveNotice(ada.addr);
        vm.warp(block.timestamp + GRACE + 1);
        codicil.open(ada.addr);
    }

    function _claim(Account memory who) internal {
        vm.prank(who.addr);
        codicil.claim(ada.addr);
    }

    function _balance(Account memory who) internal returns (uint64) {
        return decrypt(token.confidentialBalanceOf(who.addr), address(token), who.key);
    }

    function _estate() internal returns (uint64) {
        return decrypt(codicil.willOf(ada.addr).estate, address(codicil), ada.key);
    }

    // ------------------------------------------------------------------- flow

    function test_fullLife() public {
        _sealDefault();
        _deposit(1000e6);
        assertEq(_estate(), 1000e6);
        _open();
        _claim(ben);
        _claim(chi);
        _claim(dee);
        assertEq(_balance(ben), 500e6);
        assertEq(_balance(chi), 300e6);
        assertEq(_balance(dee), 200e6);
    }

    function test_strangerClaimSucceedsAndPaysZero() public {
        _sealDefault();
        _deposit(1000e6);
        _open();
        _claim(eve);
        assertEq(_balance(eve), 0);
        _claim(ben);
        assertEq(_balance(ben), 500e6);
    }

    /// Which contract emitted which event, in order: everything about a claim's shape that is public.
    function _traceOfClaim(Account memory who) internal returns (bytes32[] memory trace) {
        vm.recordLogs();
        _claim(who);
        Vm.Log[] memory logs = vm.getRecordedLogs();
        trace = new bytes32[](logs.length);
        for (uint256 i; i < logs.length; ++i) trace[i] = keccak256(abi.encode(logs[i].emitter, logs[i].topics[0]));
    }

    function test_strangerAndHeirLeaveTheSameTrace() public {
        _sealDefault();
        _deposit(1000e6);
        _open();
        assertEq(_traceOfClaim(eve), _traceOfClaim(ben));
    }

    /// The token does one step less for a wallet that has held it before. That history is already
    /// public, and the step is the same for strangers and heirs.
    function test_strangerAndHeirWhoHeldTheTokenLeaveTheSameTrace() public {
        Account memory fay = makeAccount("fay");
        token.mint(fay.addr, 1e6);
        token.mint(chi.addr, 1e6);
        _sealDefault();
        _deposit(1000e6);
        _open();
        bytes32[] memory stranger = _traceOfClaim(fay);
        assertEq(stranger, _traceOfClaim(chi));
        assertEq(stranger.length + 1, _traceOfClaim(eve).length);
    }

    function test_secondClaimPaysNothing() public {
        _sealDefault();
        _deposit(1000e6);
        _open();
        _claim(ben);
        _claim(ben);
        assertEq(_balance(ben), 500e6);
    }

    function test_heirInTwoSlotsGetsBoth() public {
        _seal([ben.addr, ben.addr, chi.addr, address(0), address(0), address(0)], [uint16(1000), 3000, 0, 0, 0]);
        _deposit(1000e6);
        _open();
        _claim(ben);
        assertEq(_balance(ben), 700e6);
    }

    function test_overAssignedSharesAreClamped() public {
        _seal([dee.addr, ben.addr, chi.addr, address(0), address(0), address(0)], [uint16(8000), 65535, 0, 0, 0]);
        _deposit(1000e6);
        _open();
        _claim(ben);
        _claim(chi);
        _claim(dee);
        assertEq(_balance(ben), 800e6);
        assertEq(_balance(chi), 200e6);
        assertEq(_balance(dee), 0);
    }

    function testFuzz_estateIsFullyDistributed(uint64 amount, uint16 a, uint16 b) public {
        amount = uint64(bound(amount, 0, FUNDS));
        _seal([dee.addr, ben.addr, chi.addr, address(0), address(0), address(0)], [a, b, 0, 0, 0]);
        _deposit(amount);
        _open();
        _claim(ben);
        _claim(chi);
        _claim(dee);
        assertEq(uint256(_balance(ben)) + _balance(chi) + _balance(dee), amount);
    }

    // ------------------------------------------------------------------ owner

    function test_unaffordableDepositCreditsZero() public {
        _sealDefault();
        _deposit(FUNDS + 1);
        assertEq(_estate(), 0);
        assertEq(_balance(ada), FUNDS);
    }

    function test_withdrawIsCappedAtTheEstate() public {
        _sealDefault();
        _deposit(100e6);
        (externalEuint64 a, bytes memory p) = encryptUint64(40e6, address(codicil), ada.addr);
        vm.prank(ada.addr);
        codicil.withdraw(a, p);
        assertEq(_estate(), 60e6);
        (a, p) = encryptUint64(999e6, address(codicil), ada.addr);
        vm.prank(ada.addr);
        codicil.withdraw(a, p);
        assertEq(_estate(), 0);
        assertEq(_balance(ada), FUNDS);
    }

    function test_revokeReturnsEverythingAndAllowsANewWill() public {
        _sealDefault();
        _deposit(100e6);
        vm.prank(ada.addr);
        codicil.revoke();
        assertEq(_balance(ada), FUNDS);
        _sealDefault();
        assertEq(_estate(), 0);
    }

    function test_amendReplacesHeirs() public {
        _sealDefault();
        _deposit(1000e6);
        (externalEaddress[6] memory a, externalEuint16[5] memory b, bytes memory p) = _terms(
            ada.addr,
            [eve.addr, address(0), address(0), address(0), address(0), address(0)],
            [uint16(0), 0, 0, 0, 0]
        );
        vm.prank(ada.addr);
        codicil.amend(a, b, p);
        _open();
        _claim(ben);
        _claim(eve);
        assertEq(_balance(ben), 0);
        assertEq(_balance(eve), 1000e6);
    }

    function test_ownerCanReadTermsAndOthersCannot() public {
        _sealDefault();
        (eaddress[6] memory h, euint16[5] memory s) = codicil.termsOf(ada.addr);
        assertEq(decrypt(h[1], address(codicil), ada.key), ben.addr);
        assertEq(decrypt(s[0], address(codicil), ada.key), 5000);
        vm.expectRevert();
        this.tryDecrypt(h[1], eve.key);
        vm.expectRevert();
        this.tryDecrypt(h[1], ben.key);
    }

    function tryDecrypt(eaddress h, uint256 key) external returns (address) {
        return decrypt(h, address(codicil), key);
    }

    // ----------------------------------------------------------------- timing

    function test_checkInCancelsNotice() public {
        _sealDefault();
        vm.warp(block.timestamp + INTERVAL + 1);
        codicil.giveNotice(ada.addr);
        vm.prank(ada.addr);
        codicil.checkIn();
        vm.warp(block.timestamp + GRACE + 1);
        vm.expectRevert(Codicil.NoticeNotGiven.selector);
        codicil.open(ada.addr);
    }

    function test_noticeRequiresAbsence() public {
        _sealDefault();
        uint256 due = block.timestamp + INTERVAL;
        vm.warp(due);
        vm.expectRevert(abi.encodeWithSelector(Codicil.OwnerStillPresent.selector, due));
        codicil.giveNotice(ada.addr);
    }

    function test_openRequiresGrace() public {
        _sealDefault();
        vm.warp(block.timestamp + INTERVAL + 1);
        codicil.giveNotice(ada.addr);
        uint256 ends = block.timestamp + GRACE;
        vm.warp(ends);
        vm.expectRevert(abi.encodeWithSelector(Codicil.GraceNotOver.selector, ends));
        codicil.open(ada.addr);
    }

    function test_noticeCannotBeRestarted() public {
        _sealDefault();
        vm.warp(block.timestamp + INTERVAL + 1);
        codicil.giveNotice(ada.addr);
        vm.expectRevert(Codicil.NoticeAlreadyGiven.selector);
        codicil.giveNotice(ada.addr);
    }

    function test_openingIsFinal() public {
        _sealDefault();
        _deposit(1000e6);
        _open();
        vm.startPrank(ada.addr);
        vm.expectRevert(Codicil.NotActive.selector);
        codicil.revoke();
        vm.expectRevert(Codicil.NotActive.selector);
        codicil.checkIn();
        vm.expectRevert(Codicil.NotActive.selector);
        codicil.open(ada.addr);
        vm.stopPrank();
    }

    function test_cannotClaimBeforeOpening() public {
        _sealDefault();
        vm.expectRevert(Codicil.NotOpen.selector);
        _claim(ben);
    }

    function test_badPeriodsAndDoubleSealRevert() public {
        (externalEaddress[6] memory a, externalEuint16[5] memory b, bytes memory p) =
            _terms(ada.addr, [ben.addr, address(0), address(0), address(0), address(0), address(0)], [uint16(0), 0, 0, 0, 0]);
        vm.startPrank(ada.addr);
        vm.expectRevert(Codicil.BadPeriod.selector);
        codicil.seal(1 hours, GRACE, a, b, p);
        vm.expectRevert(Codicil.BadPeriod.selector);
        codicil.seal(INTERVAL, 3651 days, a, b, p);
        codicil.seal(INTERVAL, GRACE, a, b, p);
        vm.expectRevert(Codicil.WillExists.selector);
        codicil.seal(INTERVAL, GRACE, a, b, p);
        vm.stopPrank();
    }

    function test_estatesAreSeparate() public {
        _sealDefault();
        _deposit(1000e6);
        token.mint(eve.addr, 50e6);
        (externalEaddress[6] memory a, externalEuint16[5] memory b, bytes memory p) =
            _terms(eve.addr, [ben.addr, address(0), address(0), address(0), address(0), address(0)], [uint16(0), 0, 0, 0, 0]);
        (externalEuint64 amt, bytes memory p2) = encryptUint64(50e6, address(codicil), eve.addr);
        vm.startPrank(eve.addr);
        token.setOperator(address(codicil), type(uint48).max);
        codicil.seal(INTERVAL, GRACE, a, b, p);
        codicil.deposit(amt, p2);
        codicil.revoke();
        vm.stopPrank();
        assertEq(_balance(eve), 50e6);
        assertEq(_estate(), 1000e6);
    }

    // ------------------------------------------------------------------- cost

    /// The protocol caps each transaction at 20M HCU, and 5M along its deepest chain. `isolate` in
    /// foundry.toml makes every call its own transaction, as it is on a live chain.
    function _report(string memory name) internal {
        FhevmHCUMeter memory m = lastHCU();
        emit log_named_uint(string.concat(name, " total HCU"), m.transaction);
        emit log_named_uint(string.concat(name, " deepest HCU"), m.maxHandle);
        assertLt(m.transaction, 20_000_000);
        assertLt(m.maxHandle, 5_000_000);
        resetHCU();
    }

    function test_everyCallFitsTheProtocolLimits() public {
        resetHCU();
        _sealDefault();
        _report("seal");
        _deposit(1000e6);
        _report("deposit");
        vm.warp(block.timestamp + INTERVAL + 1);
        codicil.giveNotice(ada.addr);
        vm.warp(block.timestamp + GRACE + 1);
        resetHCU();
        codicil.open(ada.addr);
        _report("open");
        _claim(ben);
        _report("claim");
    }
}
