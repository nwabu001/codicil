import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createWalletClient, custom, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { cleartext, ZamaSDK } from "@zama-fhe/sdk";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { chain, fheChain, isLocal } from "./chain";
import { siteKey } from "./fheKey";
import { connect, discoverWallets, ensureChain, publicClient, type WalletOption } from "./wallet";

export type Session = { address: Address; wallet: WalletClient; provider: EIP1193Provider; sdk: ZamaSDK; encryptor: Promise<ZamaSDK> };

type SessionState = {
  session: Session | null;
  wallets: WalletOption[];
  signIn: (option: WalletOption) => Promise<void>;
  signOut: () => void;
};

type Relayer = ReturnType<typeof web> | ReturnType<typeof cleartext>;

const Context = createContext<SessionState | null>(null);
const LAST_WALLET = "codicil:wallet";

function openSession(address: Address, provider: EIP1193Provider): Session {
  const wallet = createWalletClient({ account: address, chain, transport: custom(provider) });
  const open = (relayer: Relayer) =>
    new ZamaSDK(
      createConfig({
        chains: [fheChain],
        publicClient,
        walletClient: wallet,
        telemetry: "off",
        relayers: { [fheChain.id]: relayer } as Record<97 | 31337, Relayer>,
      }),
    );
  const sdk = open(isLocal ? cleartext() : web());
  // Encryption needs a large key file. Fetch it now, in the background, so that sealing is quick later.
  const encryptor = isLocal ? Promise.resolve(sdk) : siteKey().then((fheEncryptionKey) => open(web({ fheEncryptionKey })));
  return { address, wallet, provider, sdk, encryptor };
}

export function SessionProvider({ children }: { children: ReactNode }) {
  const [wallets, setWallets] = useState<WalletOption[]>([]);
  const [session, setSession] = useState<Session | null>(null);

  useEffect(() => discoverWallets(setWallets), []);

  // Reconnect quietly if this wallet already trusts the site. Never prompts.
  useEffect(() => {
    if (session) return;
    const last = wallets.find((w) => w.id === localStorage.getItem(LAST_WALLET));
    if (!last) return;
    let stale = false;
    void (async () => {
      const [account] = await last.provider.request({ method: "eth_accounts" });
      const id = await last.provider.request({ method: "eth_chainId" });
      if (!stale && account && Number(id) === chain.id) setSession(openSession(account, last.provider));
    })().catch(() => undefined);
    return () => {
      stale = true;
    };
  }, [wallets, session]);

  // A new account or network means a new session, so no decrypted value outlives its owner.
  useEffect(() => {
    if (!session) return;
    const { provider, sdk, encryptor } = session;
    const onAccounts = (accounts: Address[]) =>
      setSession(accounts[0] ? openSession(accounts[0], provider) : null);
    const onChain = (id: string) => {
      if (Number(id) !== chain.id) setSession(null);
    };
    provider.on("accountsChanged", onAccounts);
    provider.on("chainChanged", onChain);
    return () => {
      provider.removeListener("accountsChanged", onAccounts);
      provider.removeListener("chainChanged", onChain);
      sdk.dispose();
      void encryptor.then((e) => e.dispose());
    };
  }, [session]);

  const signIn = useCallback(async (option: WalletOption) => {
    const address = await connect(option.provider);
    await ensureChain(option.provider);
    localStorage.setItem(LAST_WALLET, option.id);
    setSession(openSession(address, option.provider));
  }, []);

  const signOut = useCallback(() => {
    localStorage.removeItem(LAST_WALLET);
    setSession(null);
  }, []);

  const value = useMemo(() => ({ session, wallets, signIn, signOut }), [session, wallets, signIn, signOut]);
  return <Context value={value}>{children}</Context>;
}

export function useSession(): SessionState {
  const value = useContext(Context);
  if (!value) throw new Error("useSession needs SessionProvider");
  return value;
}
