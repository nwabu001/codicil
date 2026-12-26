# Codicil

**A will that keeps its secrets.** Leave crypto to the people you choose. Who they are, what each one gets and how much there is all stay encrypted on BNB Smart Chain, even while they claim it.

| | |
|---|---|
| App | https://codicil-app.pages.dev |
| Try it without a wallet | https://codicil-app.pages.dev/try (a simulation of the contract's rules, clearly labelled) |
| Contract (BSC testnet) | [`0xaE24277d30d3CA9079c9cc6DdaC0aA6f0dfDAd12`](https://testnet.bscscan.com/address/0xaE24277d30d3CA9079c9cc6DdaC0aA6f0dfDAd12) |
| Token | Zama's cUSDCMock, [`0xbD87…9e78`](https://testnet.bscscan.com/address/0xbD875FBC6048461f703691793049Da082CeF9e78) (ERC-7984) |
| Demo video | https://youtu.be/ci1yxNvIzNE |
| Built for | BNB Chain Privacy Hackathon, Zama track: Confidential Onchain Finance |

## The problem

Crypto dies with its owner's keys, so people write inheritance contracts. On a public chain those contracts publish the estate, the heirs and every share while the owner is still alive. Relatives can see who was favoured. Thieves can see who is about to be rich.

## How it works

1. **Seal.** The owner names up to six heirs and their shares. The browser encrypts them before anything is sent.
2. **Fund.** The owner adds confidential USDC. The balance is encrypted, and so is every deposit and withdrawal.
3. **Check in.** One button resets the clock. Every other owner action does too.
4. **Notice.** If the owner misses a check-in, anyone can give public notice. The owner has a grace period to cancel it by checking in.
5. **Open and claim.** After the grace period anyone can open the will, and each heir claims.

### Anyone can claim, only heirs are paid

If only heirs could claim, claiming would expose them. So `claim` accepts every address. It compares the caller with all six encrypted names, adds up the encrypted legacies that match, and always sends an encrypted payment. For a stranger the payment is zero. The two transactions emit the same events in the same order, and tests check that ([`test_strangerAndHeirLeaveTheSameTrace`](contracts/test/Codicil.t.sol)). One detail does vary: the token adds a step for a wallet that has never held it. That history is already public, and the step is the same for strangers and heirs.

## What is encrypted, and who can decrypt it

| Fact | Type | Public | Owner | Heir |
|---|---|---|---|---|
| Who the heirs are | `eaddress[6]` | No | Yes | No |
| How many heirs there are | always six slots | No | Yes | No |
| Each share | `euint16[5]` | No | Yes | No |
| Size of the estate | `euint64` | No | Yes | No |
| What an heir received | `euint64` | No | No | Their own |
| Whether a claimant was an heir | encrypted payment | No | No | Themselves |

**Visible to everyone:** that a wallet has a will, its time limits, its check-ins, that money moved in or out (not how much), notice, opening, and which wallets claimed. Amounts are also public when USDC is shielded or unshielded.

**Nothing is ever publicly decrypted by Codicil.** The contract never calls for a decryption. Permissions are granted only to the contract, to the owner for the will's terms and estate, and to each claimant for their own payment.

## Design decisions

- **Six fixed slots.** An unused slot is an encrypted zero address with a zero share, so the number of heirs stays private.
- **A residuary heir.** Slot 0 receives whatever the other slots do not. Rounding dust and unassigned shares always have an owner, and a fuzz test checks that the whole estate is paid out.
- **No reverts on secret conditions.** A failed `require` on an encrypted fact would leak it. Shares above 100% are clamped under encryption, a withdrawal above the estate returns the estate, and a deposit the wallet cannot cover credits zero.
- **Credit what moved.** The estate grows by the amount the token reports, never by the amount requested.
- **No admin.** The contract has no owner, no pause, no upgrade path and no fee.
- **Within protocol limits.** Measured by a test against the 20,000,000 HCU transaction limit and the 5,000,000 depth limit:

| Call | HCU | Depth |
|---|---|---|
| `seal` | 1.20M | 1.20M |
| `deposit` | 0.75M | 0.37M |
| `open` | 15.53M | 3.88M |
| `claim` | 2.92M | 1.51M |

## Zama features used

- `eaddress`, `euint16`, `euint64`, `ebool` with `eq`, `select`, `min`, `add`, `sub` and `mulDiv` ([`Codicil.sol`](contracts/src/Codicil.sol))
- ERC-7984 confidential tokens through OpenZeppelin's interface, with transient permissions for token calls
- One input proof covering all eleven encrypted values of a will
- User decryption, shielding and unshielding with `@zama-fhe/sdk` ([`web/src/codicil.ts`](web/src/codicil.ts))
- `@fhevm/forge` for contract tests and HCU measurement

## Run it

You need [Foundry](https://getfoundry.sh) and Node.js 22 or newer. On Windows, clone with `git clone -c core.longpaths=true`.

```sh
# Contracts
cd contracts
npm run deps
forge test

# App, against BSC testnet
cd ../web
npm install
npm run dev
```

To run everything on your own machine with no wallet and no testnet funds:

```sh
anvil --block-time 2                 # terminal 1
cd contracts && npm run local        # terminal 2
cd web && npm run dev:local          # terminal 2
```

Open `http://localhost:5180/will?as=0`. The `as` parameter picks one of anvil's public test accounts, so `?as=1` is an heir and `?as=4` can be a stranger.

### Deploy

Run `forge build` in `contracts`, then `npm run dev` in `web` and open `/deploy.html` to deploy from a browser wallet. Or use Foundry with an encrypted keystore account:

```sh
forge script script/Deploy.s.sol --rpc-url https://bsc-testnet-rpc.publicnode.com --account <name> --broadcast
```

Put the new address in `web/.env` as `VITE_CODICIL`, then run `npm run build`.

## Layout

```
contracts/src/Codicil.sol       the whole protocol, one contract
contracts/test/Codicil.t.sol    21 unit tests and 1 fuzz test
contracts/script/               testnet deployment and local setup
web/src/codicil.ts              every read, write and decryption
web/src/session.tsx             wallet and Zama SDK session
web/src/fheKey.ts               fast, verified loading of Zama's encryption key
web/src/pages/                  the four screens
```

## Trust and limits

- **Zama's key network.** Decryption keys are split between independent operators. Enough of them acting together could decrypt.
- **The clock.** The contract knows that a check-in was missed, not that someone died.
- **The owner's key.** Whoever holds it can read, change or empty the will until it opens.
- **Timing.** Shielding an amount and adding to a will straight afterwards lets an observer guess. The app says so.
- **Unaudited, testnet only.** Codicil moves tokens. It is not a legal will.

## Path to mainnet

1. An independent audit of `Codicil.sol`, which is about 200 lines of code.
2. Deploy to BNB Smart Chain mainnet with a real confidential stablecoin and a `minPeriod` of 30 days. The testnet deployment allows one minute so that a will can be tried from start to finish.
3. Check-in reminders by email or push message, sent from public events only.
4. More assets per will, and an optional guardian who can delay an opening.

## Prior art

[Farewell](https://github.com/farewell-world) uses Zama's protocol to release encrypted *messages* after a person stops checking in. Codicil handles money: it divides and pays an estate under encryption, and hides who the heirs are even while they claim. Dead man's switch contracts with public heirs, such as Sarcophagus and several hackathon projects, came before both.

## License

[MIT](LICENSE)
