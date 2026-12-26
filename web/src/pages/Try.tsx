import { useReducer, useState } from "react";
import { Link } from "../App";
import { explorer } from "../chain";
import { parseAmount, percent, usd } from "../codicil";
import { canOpen, GRACE, INTERVAL, missed, PEOPLE, play, start, type Move, type Person, type Practice } from "../practice";
import { Sealed } from "../ui";

const REAL: [string, string][] = [
  ["A will being sealed", "0xeb4b15a147ffb6a3461995c286e014c0ff013a1d6153356b7f11c5e4a5fd816b"],
  ["A claim that paid 0.00", "0x3c4a5472836b248a1f77ade58856b8417d475e34d469cd075158737f3a6b2af1"],
  ["A claim that paid 200.00", "0x465d4b5aad0b29150ff1ef156252cfd624c819ea960ed0da6c58db1fdd93827a"],
];
const STAGES = ["Write it", "Stay in touch", "Go silent", "Claim"];

const bps = (text: string) => (/^\d{1,3}(\.\d{1,2})?$/.test(text.trim()) ? Math.round(Number(text) * 100) : null);

export function Try() {
  const [will, move] = useReducer(play, start);
  const step = will.stage === "draft" ? 0 : will.stage === "open" ? 3 : missed(will) || will.noticeAt !== null ? 2 : 1;
  return (
    <section className="desk">
      <h1>Try a practice will</h1>
      <p className="lede">Play every part yourself: the owner, the heirs and a stranger. No wallet needed.</p>
      <p className="note">This is a simulation in your browser, with made-up people and money. It follows the contract's rules, but nothing is sent to a blockchain or really encrypted.</p>
      <ol className="track" aria-label="Progress of this practice will">
        {STAGES.map((s, i) => <li key={s} aria-current={i === step ? "step" : undefined} data-past={i < step}>{s}</li>)}
      </ol>
      <div className="columns practice">
        <div aria-live="polite">
          {step === 0 && <Write move={move} />}
          {(step === 1 || step === 2) && <Wait will={will} move={move} />}
          {step === 3 && <Ask will={will} move={move} />}
        </div>
        <PublicRecord will={will} />
      </div>
      {will.stage !== "draft" && <button onClick={() => { move({ type: "reset" }); scrollTo(0, 0); }}>Start again</button>}
      <div className="foot">
        <h2>The same thing on BNB Chain</h2>
        <p>We ran a will like this one with real wallets on BSC testnet. Open the transactions and look for the amounts. They are encrypted.</p>
        <ul>{REAL.map(([label, hash]) => <li key={hash}><a href={`${explorer}/tx/${hash}`}>{label}</a></li>)}</ul>
        <p>Have a wallet? <Link href="/will">Write a will on testnet</Link></p>
      </div>
    </section>
  );
}

function Write({ move }: { move: (m: Move) => void }) {
  const [amount, setAmount] = useState("240000");
  const [daughter, setDaughter] = useState("30");
  const [son, setSon] = useState("20");
  const estate = parseAmount(amount);
  const a = bps(daughter);
  const b = bps(son);
  const rest = 10_000 - (a ?? 0) - (b ?? 0);
  const ready = estate !== null && a !== null && b !== null && rest >= 0;
  return (
    <form noValidate onSubmit={(e) => { e.preventDefault(); if (ready) move({ type: "seal", estate, daughter: a, son: b }); }}>
      <h2>You are the owner</h2>
      <p>Change anything you like, then seal it.</p>
      <label htmlFor="p-amount">Money to leave, USDC</label>
      <input id="p-amount" inputMode="decimal" autoComplete="off" value={amount} aria-invalid={estate === null} onChange={(e) => setAmount(e.target.value)} />
      {estate === null && <p className="problem">Enter an amount above zero, using digits only.</p>}
      <div className="periods">
        <div>
          <label htmlFor="p-daughter">Your daughter, %</label>
          <input id="p-daughter" inputMode="decimal" autoComplete="off" value={daughter} aria-invalid={a === null || rest < 0} onChange={(e) => setDaughter(e.target.value)} />
        </div>
        <div>
          <label htmlFor="p-son">Your son, %</label>
          <input id="p-son" inputMode="decimal" autoComplete="off" value={son} aria-invalid={b === null || rest < 0} onChange={(e) => setSon(e.target.value)} />
        </div>
      </div>
      {(a === null || b === null) && <p className="problem">Each share needs a number from 0 to 100.</p>}
      {rest < 0 && <p className="problem">The shares add up to {percent(10_000 - rest)}. Bring them down to 100% or less.</p>}
      {rest >= 0 && <p>Your partner gets the rest: <strong>{percent(rest)}</strong></p>}
      <button className="primary" disabled={!ready}>Seal my will</button>
    </form>
  );
}

function Wait({ will, move }: { will: Practice; move: (m: Move) => void }) {
  const late = missed(will);
  const here = <button className={will.noticeAt === null && !late ? "primary" : ""} onClick={() => move({ type: "checkIn" })}>I'm still here</button>;
  if (will.noticeAt !== null) {
    const open = canOpen(will);
    return (
      <>
        <h2>Notice has been given</h2>
        <p>{open ? `${GRACE} days passed without a word from you. Anyone can open the will now. Opening is final.` : `You have ${GRACE} days to cancel it by checking in. If you stay silent, the will can be opened.`}</p>
        <div className="row">
          {open ? <button className="primary" onClick={() => move({ type: "open" })}>Open the will</button> : <button className="primary" onClick={() => move({ type: "wait", days: GRACE + 1 })}>Stay silent for {GRACE + 1} days</button>}
          {here}
        </div>
      </>
    );
  }
  if (late) {
    return (
      <>
        <h2>You missed a check-in</h2>
        <p>Now anyone can give public notice, heir or not. You can still check in and nothing will happen.</p>
        <div className="row"><button className="primary" onClick={() => move({ type: "notice" })}>Give notice</button>{here}</div>
      </>
    );
  }
  return (
    <>
      <h2>Your will is sealed</h2>
      <p>Only you can read it. Check in at least every {INTERVAL} days to show you are still here.</p>
      <div className="row">
        {here}
        <button onClick={() => move({ type: "wait", days: INTERVAL + 1 })}>Stay silent for {INTERVAL + 1} days</button>
      </div>
    </>
  );
}

function Ask({ will, move }: { will: Practice; move: (m: Move) => void }) {
  const [who, setWho] = useState<Person | null>(null);
  const paid = who ? will.paid[who] : undefined;
  return (
    <>
      <h2>The will is open</h2>
      <p>Anyone can claim, even a stranger. Pick a person and claim as them.</p>
      <div className="row" role="group" aria-label="Claim as">
        {(Object.keys(PEOPLE) as Person[]).map((p) => (
          <button key={p} aria-pressed={p === who} className="pick" onClick={() => { setWho(p); move({ type: "claim", who: p }); }}>{PEOPLE[p].name}</button>
        ))}
      </div>
      {who && paid !== undefined && (
        <div className="letter" key={who}>
          <p>{PEOPLE[who].name} received</p>
          <p className="amount"><Sealed value={usd(paid)} /> <small>private USDC</small></p>
          <p>{paid === 0n ? "Nothing, and only they can tell. " : "Only they can read this. "}The public record shows one more claim, like every other.</p>
        </div>
      )}
      {Object.keys(will.paid).length === 4 && <p>Everyone has claimed. All {usd(will.estate)} USDC has been paid out.</p>}
    </>
  );
}

function PublicRecord({ will }: { will: Practice }) {
  return (
    <div className="deed">
      <h2>What everyone else sees</h2>
      <table className="public">
        <thead><tr><th scope="col">Day</th><th scope="col">Public record</th></tr></thead>
        <tbody>
          {will.record.length === 0 && <tr><td>0</td><td>Nothing yet</td></tr>}
          {will.record.map((e, i) => <tr key={i}><td>{e.day}</td><td>{e.text}{e.sealed && <> <Sealed width={8} /></>}</td></tr>)}
        </tbody>
      </table>
      <p className="note">{Object.keys(will.paid).length > 0 ? "Which of these wallets were heirs? The record does not say." : "No names, no shares, no amounts. Not even how many heirs there are."}</p>
    </div>
  );
}
