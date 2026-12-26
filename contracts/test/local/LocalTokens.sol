// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/interfaces/IERC20.sol";
import {ZamaMultiChainConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {
    ERC7984ERC20Wrapper
} from "@openzeppelin/confidential-contracts/token/ERC7984/extensions/ERC7984ERC20Wrapper.sol";

/// Local stand-ins for USDCMock and cUSDCMock, which are already live on BNB testnet.
contract LocalUSDC is ERC20("USDC (Mock)", "USDCMock") {
    function decimals() public pure override returns (uint8) {
        return 6;
    }

    function mint(address to, uint256 amount) external {
        _mint(to, amount);
    }
}

contract LocalConfidentialUSDC is ZamaMultiChainConfig, ERC7984ERC20Wrapper {
    constructor(IERC20 usdc) ERC7984("Confidential USDC (Mock)", "cUSDCMock", "") ERC7984ERC20Wrapper(usdc) {}
}
