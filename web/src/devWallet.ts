import type { EIP1193Provider } from "viem";
import { rpcUrl } from "./chain";

/**
 * Development only. Exposes anvil's unlocked public test accounts as a wallet, so the whole app can be
 * exercised on a local node. Pick an account with ?as=0 to ?as=9. Never part of a production build.
 */
export function installDevWallet() {
  const index = Number(new URLSearchParams(location.search).get("as") ?? sessionStorage.getItem("as") ?? 0);
  sessionStorage.setItem("as", String(index));
  const rpc = async (method: string, params: unknown = []) => {
    const response = await fetch(rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const { result, error } = await response.json();
    if (error) throw Object.assign(new Error(error.message), error);
    return result;
  };
  const provider = {
    request: async ({ method, params }: { method: string; params?: unknown }) => {
      if (method === "eth_requestAccounts" || method === "eth_accounts") {
        return [((await rpc("eth_accounts")) as string[])[index]];
      }
      return rpc(method, params);
    },
    on: () => undefined,
    removeListener: () => undefined,
  } as unknown as EIP1193Provider;
  const announce = () =>
    window.dispatchEvent(
      new CustomEvent("eip6963:announceProvider", {
        detail: { info: { rdns: "dev.anvil", name: `Local test account ${index}` }, provider },
      }),
    );
  window.addEventListener("eip6963:requestProvider", announce);
}
