#!/usr/bin/env bash
# Prepares a fresh local anvil node for the web app: Zama's cleartext test stack, two mock tokens and Codicil.
# Start the node first:  anvil --block-time 2
# On a fresh node the addresses match web/.env.localchain.
set -euo pipefail
cd "$(dirname "$0")/.."
export ANVIL_RPC_URL="${ANVIL_RPC_URL:-http://127.0.0.1:8545}"
# Anvil's first public test account. It is unlocked on the node, so no key is needed.
FROM=0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266

forge test --match-contract LocalStackTest

# The cleartext stack calls one Foundry cheat address that a plain node leaves empty. Give it a no-op.
cast rpc anvil_setCode 0x7109709ECfa91a80626fF3989D68f67F5b1DD12D 0x00 --rpc-url "$ANVIL_RPC_URL" >/dev/null

deploy() {
  forge create "$1" --rpc-url "$ANVIL_RPC_URL" --unlocked --from "$FROM" --broadcast --json "${@:2}" |
    grep -oE '"deployedTo": *"0x[0-9a-fA-F]{40}"' | grep -oE '0x[0-9a-fA-F]{40}'
}
USDC=$(deploy test/local/LocalTokens.sol:LocalUSDC)
CUSDC=$(deploy test/local/LocalTokens.sol:LocalConfidentialUSDC --constructor-args "$USDC")
CODICIL=$(deploy src/Codicil.sol:Codicil --constructor-args "$CUSDC" 60)
printf 'VITE_CHAIN=local\nVITE_CODICIL=%s\nVITE_CUSDC=%s\nVITE_USDC=%s\n' "$CODICIL" "$CUSDC" "$USDC" | tee ../web/.env.localchain
