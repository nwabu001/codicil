import { useCallback, useEffect, useState } from "react";
import type { Address, Hex } from "viem";
import { ActionStatus, ConnectWallet, Sealed, useAction, useNow } from "../ui";
import { claim, decryptPayout, duration, explain, onEstate, readWill, short, unshieldAll, usd, validAddress, type Will } from "../codicil";
import { useSession } from "../session";

export function FindWill({ open }: { open: (owner: string) => void }) {
  const [text, setText] = useState("");
  const [touched, setTouched] = useState(false);
  const bad = touched && !validAddress(text);
  return (
    <section className="narrow">
      <h1>Claim from a will</h1>
      <p>Enter the wallet address of the person who wrote it. They may have left you a claim link that fills this in.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (validAddress(text)) open(text.trim());
        }}
      >
        <label htmlFor="owner">Owner's wallet address</label>
        <input id="owner" value={text} onChange={(e) => setText(e.target.value)} placeholder="0x…" spellCheck={false}
          autoComplete="off" aria-invalid={bad} aria-describedby={bad ? "owner-error" : undefined} />
        {bad && <p className="problem" id="owner-error">That is not a full wallet address. It starts with 0x and has 42 characters.</p>}
        <button className="primary">Find the will</button>
      </form>
    </section>
  );
}

const receiptKey = (owner: Address, claimant: Address) => `codicil:claim:${owner}:${claimant}`.toLowerCase();

const convertedKey = (owner: Address, claimant: Address) => `${receiptKey(owner, claimant)}:converted`;

export function Claim({ owner }: { owner: Address }) {
  const { session } = useSession();
  const now = useNow();
  const [will, setWill] = useState<Will | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<Hex | null>(null);
  const [payout, setPayout] = useState<bigint | null>(null);
  const [converted, setConverted] = useState(false);
  const action = useAction();
  const me = session?.address;

  const load = useCallback(async () => {
    try {
      setWill(await readWill(owner));
      setLoadError(null);
    } catch (e) {
      setLoadError(explain(e));
    }
  }, [owner]);

  useEffect(() => {
    void load();
    const timer = setInterval(load, 15_000);
    return () => clearInterval(timer);
  }, [load]);

  useEffect(() => {
    setPayout(null);
    setConverted(!!me && localStorage.getItem(convertedKey(owner, me)) !== null);
    setReceipt(me ? (localStorage.getItem(receiptKey(owner, me)) as Hex | null) : null);
  }, [me, owner]);

  if (!will) {
    return (
      <section className="narrow">
        <h1>Will of {short(owner)}</h1>
        {loadError ? <><p className="problem">{loadError}</p><button onClick={load}>Try again</button></> : <p className="working">Reading the will…</p>}
      </section>
    );
  }
  if (will.status === "none") {
    return (
      <section className="narrow">
        <h1>No will here</h1>
        <p>{short(owner)} has no will on Codicil. Check the address, or ask whoever gave it to you. The owner may also have revoked it.</p>
      </section>
    );
  }

  const due = will.lastSeen + will.interval;
  const opens = will.noticeAt + will.grace;
  const missed = now > due;
  const stage = will.status === "open" ? 3 : will.noticeAt === 0 ? (missed ? 1 : 0) : 2;
  const stages = ["Owner checking in", "Check-in missed", "Notice given", "Open"];

  return (
    <section className="narrow">
      <h1>Will of {short(owner)}</h1>
      <ol className="track" aria-label="Progress of this will">
        {stages.map((s, i) => <li key={s} aria-current={i === stage ? "step" : undefined} data-past={i < stage}>{s}</li>)}
      </ol>

      {stage === 0 && <p>The owner checked in {duration(now - will.lastSeen)} ago. Nothing can happen unless they miss their next check-in, due in {duration(due - now)}.</p>}
      {stage === 1 && <p>The owner missed their check-in {duration(now - due)} ago. Anyone can now give public notice. The owner then has {duration(will.grace)} to cancel it.</p>}
      {stage === 2 && now <= opens && <p>Notice was given {duration(now - will.noticeAt)} ago. If the owner stays silent, the will can be opened in {duration(opens - now)}.</p>}
      {stage === 2 && now > opens && <p>The notice period has passed without a word from the owner. Anyone can open the will now. Opening is final.</p>}
      {stage === 3 && !receipt && <p>The will is open. Ask it for your legacy. Anyone can ask, and nobody else will learn whether you were named.</p>}

      {stage !== 0 && !session && <ConnectWallet reason={stage === 3 ? "Use the wallet the owner would have named." : "Any wallet can do this. It does not reveal whether you are an heir."} />}
      {session && stage === 1 && <button className="primary" disabled={action.busy} onClick={() => action.run(async (step) => { await onEstate(session, "giveNotice", owner, step); await load(); }, "Notice given.")}>Give notice</button>}
      {session && stage === 2 && now > opens && <button className="primary" disabled={action.busy} onClick={() => action.run(async (step) => { await onEstate(session, "open", owner, step); await load(); }, "The will is open.")}>Open the will</button>}

      {session && stage === 3 && (
        <>
          {receipt && (
            <div className="letter">
              <p>You received</p>
              <p className="amount"><Sealed value={payout === null ? undefined : usd(payout)} width={7} /> <small>{converted ? "USDC" : "private USDC"}</small></p>
              {payout === null && <p>{converted ? "You converted this to public USDC, so its size is visible to anyone." : "Only this wallet can read the amount."}</p>}
              {payout === 0n && <p>This will did not name this wallet, or it was already paid. Nobody else can tell.</p>}
              {payout !== null && payout > 0n && converted && <p>It is in your wallet as public USDC, so its size is now visible to anyone.</p>}
              {payout !== null && payout > 0n && !converted && <p>It is in your wallet as private USDC. Nobody else can see that you were an heir, or how much this was.</p>}
            </div>
          )}
          <div className="row">
            {!receipt && <button className="primary" disabled={action.busy} onClick={() => action.run(async (step) => {
              const handle = await claim(session, owner, step);
              localStorage.setItem(receiptKey(owner, session.address), handle);
              setReceipt(handle);
            }, "The will has answered.")}>Ask for my legacy</button>}
            {receipt && payout === null && <button className="primary" disabled={action.busy} onClick={() => action.run(async (step) => {
              step("Sign to prove this wallet is yours, then wait for decryption");
              setPayout(await decryptPayout(session, receipt));
            })}>Reveal the amount</button>}
            {payout !== null && payout > 0n && !converted && <button disabled={action.busy} onClick={() => action.run(async (step) => { await unshieldAll(session, step); localStorage.setItem(convertedKey(owner, session.address), "1"); setConverted(true); }, "Done. Public USDC is in your wallet.")}>Convert to public USDC</button>}
          </div>
          {payout !== null && payout > 0n && !converted && <p className="note">Converting makes the amount public, along with any other private USDC in this wallet.</p>}
        </>
      )}
      <ActionStatus action={action} />
    </section>
  );
}
