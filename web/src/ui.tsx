import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { explain, type Step } from "./codicil";
import { useSession } from "./session";
import { Link } from "./App";

/** Runs one wallet action at a time and reports its progress in words. */
export function useAction() {
  const [step, setStep] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const busy = useRef(false);
  const run = useCallback(async (work: (step: Step) => Promise<unknown>, success?: string) => {
    if (busy.current) return false;
    busy.current = true;
    setError(null);
    setDone(null);
    setStep("Starting");
    try {
      await work(setStep);
      setDone(success ?? null);
      return true;
    } catch (e) {
      console.error(e);
      setError(explain(e));
      return false;
    } finally {
      busy.current = false;
      setStep(null);
    }
  }, []);
  return { run, step, error, done, busy: step !== null };
}

export function ActionStatus({ action }: { action: ReturnType<typeof useAction> }) {
  return (
    <div aria-live="polite" className="status-line">
      {action.step && <p className="working">{action.step}…</p>}
      {action.error && <p className="problem">{action.error}</p>}
      {action.done && <p className="success">{action.done}</p>}
    </div>
  );
}

/** Text only its reader can see. Drawn as a bar of wax until `value` is known. */
export function Sealed({ value, width = 9 }: { value?: ReactNode; width?: number }) {
  if (value !== undefined) return <span className="unsealed">{value}</span>;
  return (
    <span className="sealed" style={{ width: `${width}ch` }}>
      <span className="sr-only">encrypted</span>
    </span>
  );
}

export function useNow() {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const timer = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

export function ConnectWallet({ reason }: { reason: string }) {
  const { wallets, signIn } = useSession();
  const action = useAction();
  return (
    <section className="connect">
      <h2>Connect a wallet</h2>
      <p>{reason}</p>
      {wallets.length === 0 ? (
        <p className="note">
          No wallet was found in this browser. Install <a href="https://metamask.io/download">MetaMask</a> or another
          BNB Chain wallet, or open this page inside your wallet app's browser.
        </p>
      ) : (
        <div className="row">
          {wallets.map((w) => (
            <button key={w.id} className="primary" disabled={action.busy} onClick={() => action.run((step) => { step(`Approve the connection in ${w.name}`); return signIn(w); })}>
              {w.icon && <img src={w.icon} alt="" width={20} height={20} />}
              {w.name}
            </button>
          ))}
        </div>
      )}
      <ActionStatus action={action} />
      <p className="note">Just looking? <Link href="/try">Try a practice will</Link> without a wallet.</p>
    </section>
  );
}
