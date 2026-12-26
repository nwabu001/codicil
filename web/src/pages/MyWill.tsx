import { useCallback, useEffect, useState } from "react";
import type { Address } from "viem";
import { ActionStatus, ConnectWallet, Sealed, useAction, useNow } from "../ui";
import {
  amendWill, decryptEstate, decryptPrivateBalance, decryptTerms, deposit, duration, explain, mintTestUsdc, parseAmount,
  percent, readPublicBalances, readWill, sealWill, shield, short, simple, usd, validAddress, withdraw,
  type Terms, type Will,
} from "../codicil";
import { SLOTS } from "../chain";
import { useSession, type Session } from "../session";

const DAY = 86_400;
const INTERVALS: [number, string][] = [[120, "2 minutes (for testing)"], [30 * DAY, "30 days"], [90 * DAY, "3 months"], [180 * DAY, "6 months"], [365 * DAY, "1 year"]];
const GRACES: [number, string][] = [[60, "1 minute (for testing)"], [7 * DAY, "7 days"], [14 * DAY, "14 days"], [30 * DAY, "30 days"]];

export function MyWill() {
  const { session } = useSession();
  if (!session) {
    return (
      <section className="narrow">
        <h1>My will</h1>
        <ConnectWallet reason="Your will belongs to your wallet. Only that wallet can read or change it." />
      </section>
    );
  }
  return <Desk key={session.address} session={session} />;
}

function Desk({ session }: { session: Session }) {
  const [will, setWill] = useState<Will | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    try {
      setWill(await readWill(session.address));
      setError(null);
    } catch (e) {
      setError(explain(e));
    }
  }, [session.address]);
  // Keep watching, so an owner with this page open sees a notice as soon as someone gives it.
  useEffect(() => {
    void load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  if (error && !will) return <section className="narrow"><h1>My will</h1><p className="problem">{error}</p><button onClick={load}>Try again</button></section>;
  if (!will) return <section className="narrow"><h1>My will</h1><p className="working">Reading your will…</p></section>;
  if (will.status === "none") {
    return (
      <section className="desk">
        <h1>Write your will</h1>
        <p className="lede">Heirs and shares are encrypted in your browser. You can change them as often as you like.</p>
        <Composer submitLabel="Seal my will" withPeriods onSubmit={async (terms, interval, grace, step) => {
          await sealWill(session, terms, interval, grace, step);
          await load();
        }} />
      </section>
    );
  }
  if (will.status === "open") {
    return <section className="narrow"><h1>Your will has opened</h1><p>The notice period ended without a check-in, so your heirs can now claim. This is final and cannot be undone from this wallet.</p></section>;
  }
  return <ActiveWill session={session} will={will} reload={load} />;
}

// ------------------------------------------------------------------ composer

type Draft = { address: string; share: string };

function toBps(text: string): number | null {
  if (!/^\d{1,3}(\.\d{1,2})?$/.test(text.trim())) return null;
  const bps = Math.round(Number(text) * 100);
  return bps > 0 && bps <= 10_000 ? bps : null;
}

function Composer({ initial, submitLabel, withPeriods, onSubmit }: {
  initial?: Terms;
  submitLabel: string;
  withPeriods?: boolean;
  onSubmit: (terms: Terms, interval: number, grace: number, step: (s: string) => void) => Promise<void>;
}) {
  const [rest, setRest] = useState(initial?.[0]?.address ?? "");
  const [others, setOthers] = useState<Draft[]>(
    initial?.slice(1).map((h) => ({ address: h.address, share: String(h.bps / 100) })) ?? [{ address: "", share: "" }],
  );
  const [interval, setIntervalLength] = useState(90 * DAY);
  const [grace, setGrace] = useState(14 * DAY);
  const [checked, setChecked] = useState(false);
  const action = useAction();

  const total = others.reduce((sum, o) => sum + (toBps(o.share) ?? 0), 0);
  const over = total > 10_000;
  const valid = validAddress(rest) && !over && others.every((o) => validAddress(o.address) && toBps(o.share) !== null);
  const edit = (i: number, change: Partial<Draft>) => setOthers(others.map((o, j) => (i === j ? { ...o, ...change } : o)));

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(true);
        if (!valid) return;
        const terms: Terms = [
          { address: rest.trim() as Address, bps: 10_000 - total },
          ...others.map((o) => ({ address: o.address.trim() as Address, bps: toBps(o.share)! })),
        ];
        void action.run((step) => onSubmit(terms, interval, grace, step));
      }}
    >
      <fieldset disabled={action.busy}>
        <legend>Heirs</legend>
        {others.map((o, i) => {
          const badAddress = checked && !validAddress(o.address);
          const badShare = checked && toBps(o.share) === null;
          return (
            <div className="heir" key={i}>
              <div>
                <label htmlFor={`heir-${i}`}>Heir {i + 1} wallet address</label>
                <input id={`heir-${i}`} value={o.address} placeholder="0x…" spellCheck={false} autoComplete="off" aria-invalid={badAddress} onChange={(e) => edit(i, { address: e.target.value })} />
                {badAddress && <p className="problem">Enter a full wallet address, starting with 0x.</p>}
              </div>
              <div className="share">
                <label htmlFor={`share-${i}`}>Share, %</label>
                <input id={`share-${i}`} value={o.share} inputMode="decimal" placeholder="25" autoComplete="off" aria-invalid={badShare} onChange={(e) => edit(i, { share: e.target.value })} />
                {badShare && <p className="problem">0.01 to 100</p>}
              </div>
              <button type="button" className="quiet" aria-label={`Remove heir ${i + 1}`} onClick={() => setOthers(others.filter((_, j) => j !== i))}>Remove</button>
            </div>
          );
        })}
        {others.length < SLOTS - 1 && <button type="button" onClick={() => setOthers([...others, { address: "", share: "" }])}>Add an heir</button>}
        <div className="heir residue">
          <div>
            <label htmlFor="rest">Who gets the rest</label>
            <input id="rest" value={rest} placeholder="0x…" spellCheck={false} autoComplete="off" aria-invalid={checked && !validAddress(rest)} aria-describedby="rest-help" onChange={(e) => setRest(e.target.value)} />
            {checked && !validAddress(rest) && <p className="problem">Someone has to receive whatever is left over. Enter their wallet address.</p>}
            <p className="note" id="rest-help">They receive everything you did not assign above.</p>
          </div>
          <div className="share"><span className="label">Share</span><output>{over ? "Over 100%" : percent(10_000 - total)}</output></div>
        </div>
        {over && <p className="problem">The shares add up to {percent(total)}. Bring them down to 100% or less.</p>}
      </fieldset>

      {withPeriods && (
        <fieldset disabled={action.busy} className="periods">
          <legend>If you go silent</legend>
          <div>
            <label htmlFor="interval">I will check in at least every</label>
            <select id="interval" value={interval} onChange={(e) => setIntervalLength(Number(e.target.value))}>{INTERVALS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>
          <div>
            <label htmlFor="grace">After notice is given, wait</label>
            <select id="grace" value={grace} onChange={(e) => setGrace(Number(e.target.value))}>{GRACES.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
          </div>
          <p className="note">These time limits are public. To change them later, revoke the will and write a new one.</p>
        </fieldset>
      )}
      <button className="primary" disabled={action.busy}>{submitLabel}</button>
      <ActionStatus action={action} />
    </form>
  );
}

// --------------------------------------------------------------- active will

function ActiveWill({ session, will, reload }: { session: Session; will: Will; reload: () => Promise<void> }) {
  const now = useNow();
  const [terms, setTerms] = useState<Terms | null>(null);
  const [estate, setEstate] = useState<bigint | null>(null);
  const [amending, setAmending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [copied, setCopied] = useState(false);
  const life = useAction();
  const reading = useAction();
  const due = will.lastSeen + will.interval;
  const link = `${location.origin}/claim/${session.address}`;

  // The estate handle changes with every deposit or withdrawal, so an old amount is never shown.
  useEffect(() => setEstate(null), [will.estate]);

  const read = () =>
    reading.run(async (step) => {
      step("Sign to prove this wallet is yours, then wait for decryption");
      setTerms(await decryptTerms(session));
      setEstate(await decryptEstate(session, will));
    });

  return (
    <section className="desk">
      <h1>My will</h1>

      <div className={`alive ${will.noticeAt || now > due ? "late" : ""}`}>
        <div>
          {will.noticeAt ? (
            <><h2>Notice has been given</h2><p>{now > will.noticeAt + will.grace ? "Your will can be opened at any moment." : `Your will can be opened in ${duration(will.noticeAt + will.grace - now)}.`} Check in now to cancel.</p></>
          ) : now > due ? (
            <><h2>You missed a check-in</h2><p>Anyone can now give notice. Check in to reset the clock.</p></>
          ) : (
            <><h2>Next check-in due in {duration(due - now)}</h2><p>Last seen {duration(now - will.lastSeen)} ago. After notice, your heirs would wait {duration(will.grace)}.</p></>
          )}
        </div>
        <button className="primary" disabled={life.busy} onClick={() => life.run(async (step) => { await simple(session, "checkIn", step); await reload(); }, "Checked in.")}>I'm still here</button>
      </div>
      <ActionStatus action={life} />

      <div className="columns">
        <div>
          <h2>Terms</h2>
          {amending && terms ? (
            <>
              <Composer initial={terms} submitLabel="Reseal my will" onSubmit={async (next, _i, _g, step) => {
                await amendWill(session, next, step);
                setTerms(next);
                setAmending(false);
                await reload();
              }} />
              <button className="quiet" onClick={() => setAmending(false)}>Keep the current terms</button>
            </>
          ) : (
            <>
              <table className="terms">
                <thead><tr><th scope="col">Heir</th><th scope="col">Share</th></tr></thead>
                <tbody>
                  {terms
                    ? terms.map((h, i) => <tr key={i}><td><Sealed value={<span title={h.address}>{short(h.address)}</span>} /></td><td><Sealed value={i === 0 ? `The rest (${percent(h.bps)})` : percent(h.bps)} /></td></tr>)
                    : Array.from({ length: SLOTS }, (_, i) => <tr key={i}><td><Sealed width={13} /></td><td><Sealed width={7} /></td></tr>)}
                </tbody>
              </table>
              <p className="note">{terms ? "Shown on this screen only. The chain still holds six encrypted lines." : "This is what everyone else sees."}</p>
              <div className="row">
                {!terms ? <button disabled={reading.busy} onClick={read}>Read my will</button> : <><button onClick={() => setAmending(true)}>Change heirs or shares</button><button className="quiet" onClick={() => { setTerms(null); setEstate(null); }}>Hide</button></>}
              </div>
              <ActionStatus action={reading} />
            </>
          )}
        </div>
        <Funds session={session} estate={estate} reload={reload} onReveal={async () => setEstate(await decryptEstate(session, will))} />
      </div>

      <div className="columns foot">
        <div>
          <h2>Tell your heirs where to look</h2>
          <p>Leave this link with your papers. It says nothing about who is named.</p>
          <div className="copy"><code>{link}</code><button onClick={() => navigator.clipboard.writeText(link).then(() => setCopied(true))}>{copied ? "Copied" : "Copy link"}</button></div>
        </div>
        <div>
          <h2>Revoke</h2>
          <p>Tear up the will and return the whole estate to this wallet.</p>
          {confirming ? (
            <div className="row">
              <button className="danger" disabled={life.busy} onClick={() => life.run(async (step) => { await simple(session, "revoke", step); await reload(); })}>Yes, revoke my will</button>
              <button className="quiet" onClick={() => setConfirming(false)}>Keep it</button>
            </div>
          ) : <button onClick={() => setConfirming(true)}>Revoke my will</button>}
        </div>
      </div>
    </section>
  );
}

// -------------------------------------------------------------------- funds

function Funds({ session, estate, reload, onReveal }: { session: Session; estate: bigint | null; reload: () => Promise<void>; onReveal: () => Promise<void> }) {
  const [open, setOpen] = useState<{ usdc: bigint; gas: bigint } | null>(null);
  const [hidden, setHidden] = useState<bigint | null>(null);
  const [toShield, setToShield] = useState("");
  const [toMove, setToMove] = useState("");
  const moving = useAction();
  const action = useAction();
  const busy = moving.busy || action.busy;

  const refresh = useCallback(async () => {
    setOpen(await readPublicBalances(session.address).catch(() => null));
  }, [session.address]);
  useEffect(() => void refresh(), [refresh]);

  const shieldAmount = parseAmount(toShield);
  const moveAmount = parseAmount(toMove);
  const after = async () => {
    setHidden(null);
    await Promise.all([refresh(), reload()]);
  };

  return (
    <div>
      <h2>Estate</h2>
      <p className="amount"><Sealed value={estate === null ? undefined : usd(estate)} width={7} /> <small>private USDC</small></p>
      {estate === null && <button className="quiet" disabled={busy} onClick={() => moving.run((step) => { step("Sign, then wait for decryption"); return onReveal(); })}>Reveal to me</button>}

      <label htmlFor="move">Amount, USDC</label>
      <div className="inline">
        <input id="move" value={toMove} inputMode="decimal" placeholder="500" autoComplete="off" onChange={(e) => setToMove(e.target.value)} aria-invalid={toMove !== "" && moveAmount === null} />
        <button className="primary" disabled={busy || moveAmount === null} onClick={() => moving.run(async (step) => {
          const balance = hidden ?? (step("Checking your private balance. Sign if asked"), await decryptPrivateBalance(session));
          if (balance < moveAmount!) throw new Error(`This wallet holds ${usd(balance)} private USDC. Shield more first.`);
          await deposit(session, moveAmount!, step);
          setToMove("");
          await after();
        }, "Added to your estate.")}>Add</button>
        <button disabled={busy || moveAmount === null} onClick={() => moving.run(async (step) => {
          await withdraw(session, moveAmount!, step);
          setToMove("");
          await after();
        }, "Returned to your wallet. If you asked for more than the estate held, you got all of it.")}>Take back</button>
      </div>
      <ActionStatus action={moving} />

      <h3>In this wallet</h3>
      <dl>
        <dt>Private USDC</dt>
        <dd><Sealed value={hidden === null ? undefined : usd(hidden)} width={7} /> {hidden === null && <button className="quiet" disabled={busy} onClick={() => action.run(async (step) => { step("Sign, then wait for decryption"); setHidden(await decryptPrivateBalance(session)); })}>Reveal to me</button>}</dd>
        <dt>Public USDC</dt>
        <dd>{open ? usd(open.usdc) : "Not loaded"} <button className="quiet" disabled={busy} onClick={() => action.run(async (step) => { await mintTestUsdc(session, step); await refresh(); }, "10,000 test USDC received.")}>Get test USDC</button></dd>
      </dl>
      {open?.gas === 0n && <p className="problem">This wallet has no test BNB for gas. Get some from the <a href="https://www.bnbchain.org/en/testnet-faucet">BNB Chain faucet</a>.</p>}
      <label htmlFor="shield">Make public USDC private</label>
      <div className="inline">
        <input id="shield" value={toShield} inputMode="decimal" placeholder="1000" autoComplete="off" onChange={(e) => setToShield(e.target.value)} aria-invalid={toShield !== "" && shieldAmount === null} />
        <button disabled={busy || shieldAmount === null} onClick={() => action.run(async (step) => {
          if (open && open.usdc < shieldAmount!) throw new Error(`This wallet holds ${usd(open.usdc)} public USDC. Get test USDC first.`);
          await shield(session, shieldAmount!, step);
          setToShield("");
          await after();
        }, "Shielded. It is now private USDC.")}>Shield</button>
      </div>
      <p className="note">The amount you shield is public. What you add to your will is not.</p>
      <ActionStatus action={action} />
    </div>
  );
}
