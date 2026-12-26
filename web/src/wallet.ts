import { createPublicClient, createWalletClient, custom, http, type Address, type EIP1193Provider } from "viem";
import { chain, rpcUrl } from "./chain";

export type WalletOption = { id: string; name: string; icon?: string; provider: EIP1193Provider };

export const publicClient = createPublicClient({ chain, transport: http(rpcUrl), pollingInterval: 1500 });

/** Wallets announce themselves over EIP-6963, so several can be installed without fighting. */
export function discoverWallets(onChange: (wallets: WalletOption[]) => void): () => void {
  const found = new Map<string, WalletOption>();
  const onAnnounce = (event: Event) => {
    const { info, provider } = (event as CustomEvent).detail;
    found.set(info.rdns, { id: info.rdns, name: info.name, icon: info.icon, provider });
    onChange([...found.values()]);
  };
  window.addEventListener("eip6963:announceProvider", onAnnounce);
  window.dispatchEvent(new Event("eip6963:requestProvider"));
  const legacy = (window as { ethereum?: EIP1193Provider }).ethereum;
  const timer = setTimeout(() => {
    if (found.size === 0 && legacy) onChange([{ id: "injected", name: "Browser wallet", provider: legacy }]);
  }, 400);
  return () => {
    clearTimeout(timer);
    window.removeEventListener("eip6963:announceProvider", onAnnounce);
  };
}

export async function connect(provider: EIP1193Provider): Promise<Address> {
  // Ask for permission every time, so the wallet always lets the person choose an account.
  try {
    await provider.request({ method: "wallet_requestPermissions", params: [{ eth_accounts: {} }] });
  } catch (error) {
    const code = (error as { code?: number }).code;
    if (code === 4001 || code === -32002) throw error; // declined, or a request is already open
  }
  const [account] = await provider.request({ method: "eth_requestAccounts" });
  if (!account) throw new Error("The wallet did not share an account.");
  await ensureChain(provider);
  return account;
}

export async function ensureChain(provider: EIP1193Provider): Promise<void> {
  const client = createWalletClient({ transport: custom(provider) });
  if ((await client.getChainId()) === chain.id) return;
  try {
    await client.switchChain({ id: chain.id });
  } catch (error) {
    if ((error as { code?: number }).code === 4001) throw error;
    await client.addChain({ chain });
    await client.switchChain({ id: chain.id });
  }
}
