// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {TestFhevm} from "@fhevm/forge/TestFhevm.sol";

/// Writes Zama's cleartext test stack onto a local anvil node. Opt in with ANVIL_RPC_URL.
contract LocalStackTest is TestFhevm {
    function test_installStack() public {
        vm.skip(bytes(vm.envOr("ANVIL_RPC_URL", string(""))).length == 0);
        fhevm.createSelectFork(getFhevmChain("local", "anvil"));
        assertEq(block.chainid, 31337);
    }
}
