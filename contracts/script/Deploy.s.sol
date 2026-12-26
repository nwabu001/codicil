// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {Script} from "forge-std/Script.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {Codicil} from "../src/Codicil.sol";

/// Deploys Codicil to BNB Smart Chain testnet. Sign with a Foundry keystore account or a hardware wallet:
///   forge script script/Deploy.s.sol --rpc-url https://bsc-testnet-rpc.publicnode.com --account <name> --broadcast
contract Deploy is Script {
    /// Zama's cUSDCMock on BNB Smart Chain testnet.
    IERC7984 internal constant CUSDC = IERC7984(0xbD875FBC6048461f703691793049Da082CeF9e78);
    /// Short periods, so that a will can be tried from start to finish in minutes.
    uint32 internal constant MIN_PERIOD = 60;

    function run() external returns (Codicil codicil) {
        require(block.chainid == 97, "BNB Smart Chain testnet only");
        vm.startBroadcast();
        codicil = new Codicil(CUSDC, MIN_PERIOD);
        vm.stopBroadcast();
    }
}
