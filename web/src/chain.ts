import type { Address, Chain } from "viem";
import { bscTestnet as bscTestnetViem, hardhat as hardhatViem } from "viem/chains";
import { bscTestnet as bscTestnetFhe, hardhat as hardhatFhe } from "@zama-fhe/sdk/chains";

export const isLocal = import.meta.env.VITE_CHAIN === "local";

export const chain: Chain = isLocal ? hardhatViem : bscTestnetViem;
// @fhevm/forge signs for a different gateway than the SDK's hardhat preset expects.
const forgeFhe = {
  ...hardhatFhe,
  gatewayChainId: 100733346448153,
  verifyingContractAddressInputVerification: "0x6189F6c0c3E40B4a3c72ec86262295D78d845297",
  verifyingContractAddressDecryption: "0xEaaA2FC6BC259dF015Aa7Dc8e59e0B67df622721",
} as const;
export const rpcUrl = isLocal ? (import.meta.env.VITE_RPC ?? "http://127.0.0.1:8545") : "https://bsc-testnet-rpc.publicnode.com";
export const fheChain = { ...(isLocal ? forgeFhe : bscTestnetFhe), network: rpcUrl };

export const CODICIL = import.meta.env.VITE_CODICIL as Address;
export const CUSDC = import.meta.env.VITE_CUSDC as Address;
export const USDC = import.meta.env.VITE_USDC as Address;

export const explorer = "https://testnet.bscscan.com";
export const SLOTS = 6;
export const DECIMALS = 6;
