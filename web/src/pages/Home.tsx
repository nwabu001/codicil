import { useState } from "react";
import { Link } from "../App";
import { Sealed } from "../ui";

const VIEWS = ["You", "Your daughter", "Everyone else"] as const;
type View = (typeof VIEWS)[number];

const CAPTION: Record<View, string> = {
  You: "You wrote it, so you can read all of it.",
  "Your daughter": "After the will opens she learns what she received. Not the total, and not what anyone else got.",
  "Everyone else": "A will exists. It has six lines, like every other will. That is all.",
};

const LINES = [
  { who: "My wife", share: "The rest (45%)", amount: "108,000" },
  { who: "My daughter", share: "30%", amount: "72,000" },
  { who: "My son", share: "20%", amount: "48,000" },
  { who: "Village clinic", share: "5%", amount: "12,000" },
  { who: "Unused", share: "0%", amount: "0" },
  { who: "Unused", share: "0%", amount: "0" },
];

function Example() {
  const [view, setView] = useState<View>("Everyone else");
  const all = view === "You";
  return (
    <figure className="deed">
      <div className="views" role="group" aria-label="Read this will as">
        {VIEWS.map((v) => (
          <button key={v} aria-pressed={v === view} onClick={() => setView(v)}>{v}</button>
        ))}
      </div>
      <table>
        <thead>
          <tr><th scope="col">Heir</th><th scope="col">Share</th><th scope="col">USDC</th></tr>
        </thead>
        <tbody>
          {LINES.map((line, i) => {
            const hers = view === "Your daughter" && i === 1;
            return (
              <tr key={i}>
                <td><Sealed value={all ? line.who : undefined} width={12} /></td>
                <td><Sealed value={all ? line.share : undefined} width={7} /></td>
                <td><Sealed value={all || hers ? line.amount : undefined} width={9} /></td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <figcaption>{CAPTION[view]} <span>An example, not a real will.</span></figcaption>
    </figure>
  );
}

export function Home() {
  return (
    <>
      <section className="hero">
        <div>
          <h1>A will that keeps its secrets</h1>
          <p className="lede">
            Leave crypto to the people you choose. Who they are, what they get and how much there is all stay encrypted
            on BNB Chain, even while they claim it.
          </p>
          <div className="row">
            <Link href="/will" className="button primary">Write my will</Link>
            <Link href="/try" className="button">Try it without a wallet</Link>
          </div>
        </div>
        <Example />
      </section>

      <section className="split">
        <h2>On a public chain, a will is a target list</h2>
        <div>
          <p>
            Inheritance contracts already exist. They publish the estate, the heirs and each share while the owner is
            still alive. Relatives can read who was favoured. Thieves can read who is about to be rich.
          </p>
          <p>
            Codicil never decrypts any of it to do its job. The contract divides the estate and pays the heirs while
            every name and number is still encrypted.
          </p>
        </div>
      </section>

      <section className="split">
        <h2>How it works</h2>
        <ol className="steps">
          <li><h3>Seal</h3><p>Name up to six heirs and their shares. Your browser encrypts them before anything is sent.</p></li>
          <li><h3>Check in</h3><p>Press one button every so often to show you are still here. Anything you do in Codicil counts.</p></li>
          <li><h3>Notice</h3><p>Miss a check-in and anyone can give public notice. You then have a grace period to cancel it.</p></li>
          <li><h3>Claim</h3><p>If you never answer, the will opens. Each heir claims, and only they can read what arrived.</p></li>
        </ol>
      </section>

      <section className="split">
        <h2>Anyone can claim. Only heirs are paid.</h2>
        <div>
          <p>
            If only heirs could claim, claiming would expose them. So Codicil lets every address ask. The contract
            compares the caller with all six encrypted names and always sends an encrypted payment.
          </p>
          <p>For a stranger that payment is zero, and nobody but the stranger can tell.</p>
          <Link href="/privacy">See exactly who can see what</Link>
        </div>
      </section>
    </>
  );
}
