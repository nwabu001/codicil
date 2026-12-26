const ROWS: [string, string, string, string, string][] = [
  ["Who the heirs are", "No", "Yes", "No", "Encrypted addresses, compared under encryption"],
  ["How many heirs there are", "No", "Yes", "No", "Every will has six lines. Unused ones look the same"],
  ["Each share", "No", "Yes", "No", "Encrypted, and capped at 100% under encryption"],
  ["Size of the estate", "No", "Yes", "No", "Encrypted balance, moved with encrypted transfers"],
  ["What an heir received", "No", "No", "Their own", "Encrypted payment that only the claimant can decrypt"],
  ["Whether a claimant was an heir", "No", "No", "Themselves", "Strangers are paid an encrypted zero"],
];

export function Privacy() {
  return (
    <article className="prose">
      <h1>Who can see what</h1>
      <p className="lede">A privacy tool should be exact about its limits. These are ours.</p>

      <h2>Kept secret</h2>
      <div className="scroll" tabIndex={0} role="region" aria-label="What is kept secret">
        <table className="matrix">
          <thead><tr><th scope="col">Fact</th><th scope="col">Public</th><th scope="col">Owner</th><th scope="col">Heir</th><th scope="col">How</th></tr></thead>
          <tbody>
            {ROWS.map(([fact, ...cells]) => (
              <tr key={fact}><th scope="row">{fact}</th>{cells.map((c, i) => <td key={i}>{c}</td>)}</tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Visible to everyone</h2>
      <ul>
        <li>That a wallet has a will, its time limits, and when its owner last checked in.</li>
        <li>That money was added or taken back, and when, but not how much.</li>
        <li>That notice was given, that the will opened, and which wallets asked it for a payment.</li>
        <li>Amounts that enter or leave encryption. Turning public USDC into private USDC shows the amount, and so does turning it back.</li>
      </ul>

      <h2>Habits that protect you</h2>
      <ul>
        <li>Shield money in round amounts, well before you add it to a will. Then the two are hard to link.</li>
        <li>Heirs who turn a legacy into public USDC reveal its size. Keep it private, or convert it in parts.</li>
        <li>Because anyone can claim, friends of the family can too. Every extra claim makes the real heirs harder to pick out.</li>
      </ul>

      <h2>What you are trusting</h2>
      <ul>
        <li><strong>Zama's key network.</strong> Decryption keys are split between independent operators. Enough of them acting together could decrypt.</li>
        <li><strong>The clock.</strong> The contract knows you missed a check-in, not that you died. Choose a period you will never miss by accident.</li>
        <li><strong>Your own key.</strong> Whoever holds it can read, change or empty the will until it opens.</li>
        <li><strong>The contract.</strong> It has no admin and cannot be upgraded. It is also unaudited, and runs on testnet only.</li>
      </ul>

      <h2>Not a legal will</h2>
      <p>Codicil moves tokens. It does not replace a will that a court would recognise, and it does not settle tax or disputes.</p>
    </article>
  );
}
