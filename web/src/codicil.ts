import {
  BaseError,
  ContractFunctionRevertedError,
  UserRejectedRequestError,
  erc20Abi,
  formatUnits,
  isAddress,
  parseAbi,
  parseEventLogs,
  parseUnits,
  zeroAddress,
  type Address,
  type Hex,
} from "viem";
import { codicilAbi } from "./abi";
import { CODICIL, CUSDC, DECIMALS, SLOTS, USDC, isLocal } from "./chain";
import type { Session } from "./session";
import { publicClient } from "./wallet";

export type Will = {
  status: "none" | "active" | "open";
  lastSeen: number;
  noticeAt: number;
  interval: number;
  grace: number;
  estate: Hex;
};
export type Heir = { address: Address; bps: number };
/** heirs[0] is the residuary heir. Its `bps` is whatever the others leave. */
export type Terms = Heir[];
export type Step = (label: string) => void;

const mintAbi = parseAbi(["function mint(address to, uint256 amount)"]);
const unwrapAbi = parseAbi(["function unwrapRequester(bytes32 requestId) view returns (address)"]);
const STATUS = ["none", "active", "open"] as const;

// ------------------------------------------------------------------- reading

export async function readWill(owner: Address): Promise<Will> {
  const w = await publicClient.readContract({
    address: CODICIL,
    abi: codicilAbi,
    functionName: "willOf",
    args: [owner],
  });
  return {
    status: STATUS[w.status] ?? "none",
    lastSeen: Number(w.lastSeen),
    noticeAt: Number(w.noticeAt),
    interval: w.interval,
    grace: w.grace,
    estate: w.estate,
  };
}

export async function readPublicBalances(address: Address): Promise<{ usdc: bigint; gas: bigint }> {
  const [usdc, gas] = await Promise.all([
    publicClient.readContract({ address: USDC, abi: erc20Abi, functionName: "balanceOf", args: [address] }),
    publicClient.getBalance({ address }),
  ]);
  return { usdc, gas };
}

/**
 * A permit is dated by this computer's clock, and a new ciphertext takes a moment to reach the
 * decryption network. Either one can fail the first attempt, so wait a little and ask again.
 */
async function patiently<T>(read: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await read();
    } catch (error) {
      if (attempt === 5 || (error as Error).name !== "DecryptionFailedError") throw error;
      await new Promise((resolve) => setTimeout(resolve, 1_500 * attempt));
    }
  }
}

const decryptValues = (s: Session, handles: Hex[]) =>
  patiently(() =>
    s.sdk.decryption.decryptValues(handles.map((encryptedValue) => ({ encryptedValue, contractAddress: CODICIL }))),
  );

export async function decryptEstate(s: Session, will: Will): Promise<bigint> {
  const values = await decryptValues(s, [will.estate]);
  return BigInt(values[will.estate] as bigint);
}

export async function decryptTerms(s: Session): Promise<Terms> {
  const [heirs, shares] = await publicClient.readContract({
    address: CODICIL,
    abi: codicilAbi,
    functionName: "termsOf",
    args: [s.address],
  });
  const handles = [...heirs, ...shares];
  const values = await decryptValues(s, handles);
  const named = shares.map((h, i) => ({ address: values[heirs[i + 1]!] as Address, bps: Number(values[h]) }));
  const residue = 10_000 - named.reduce((sum, h) => sum + h.bps, 0);
  return [
    { address: values[heirs[0]] as Address, bps: residue },
    ...named.filter((h) => h.address !== zeroAddress || h.bps > 0),
  ];
}

export async function decryptPrivateBalance(s: Session): Promise<bigint> {
  return patiently(() => s.sdk.createWrappedToken(CUSDC).balanceOf(s.address));
}

export async function decryptPayout(s: Session, handle: Hex): Promise<bigint> {
  const values = await decryptValues(s, [handle]);
  return BigInt(values[handle] as bigint);
}

// ------------------------------------------------------------------- writing

type Call = Pick<Parameters<Session["wallet"]["writeContract"]>[0], "address" | "abi" | "functionName" | "args">;

async function send(s: Session, call: Call) {
  // Simulating first turns a revert into a readable reason before the wallet opens.
  const { request } = await publicClient.simulateContract({ ...call, account: s.address } as never);
  // Encrypted calls use slightly different gas from block to block, so an exact estimate can run out.
  const estimate = await publicClient.estimateContractGas({ ...call, account: s.address } as never);
  const hash = await s.wallet.writeContract({ ...(request as object), gas: (estimate * 13n) / 10n } as never);
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") throw new Error("The transaction was mined but failed. Nothing changed.");
  return receipt;
}

const codicil = (functionName: string, args: unknown[] = []) =>
  ({ address: CODICIL, abi: codicilAbi, functionName, args }) as Call;

async function encryptTerms(s: Session, terms: Terms) {
  const heirs = Array.from({ length: SLOTS }, (_, i) => terms[i]?.address ?? zeroAddress);
  const shares = Array.from({ length: SLOTS - 1 }, (_, i) => BigInt(terms[i + 1]?.bps ?? 0));
  const { encryptedValues, inputProof } = await (await s.encryptor).encrypt({
    values: [
      ...heirs.map((value) => ({ value, type: "eaddress" as const })),
      ...shares.map((value) => ({ value, type: "euint16" as const })),
    ],
    contractAddress: CODICIL,
    userAddress: s.address,
  });
  return [encryptedValues.slice(0, SLOTS), encryptedValues.slice(SLOTS), inputProof];
}

async function encryptAmount(s: Session, value: bigint) {
  const { encryptedValues, inputProof } = await (await s.encryptor).encrypt({
    values: [{ value, type: "euint64" }],
    contractAddress: CODICIL,
    userAddress: s.address,
  });
  return [encryptedValues[0], inputProof];
}

export async function sealWill(s: Session, terms: Terms, interval: number, grace: number, step: Step) {
  step("Encrypting heirs and shares in your browser. This can take 20 seconds");
  const encrypted = await encryptTerms(s, terms);
  step("Confirm in your wallet to seal the will");
  await send(s, codicil("seal", [interval, grace, ...encrypted]));
}

export async function amendWill(s: Session, terms: Terms, step: Step) {
  step("Encrypting the new terms in your browser. This can take 20 seconds");
  const encrypted = await encryptTerms(s, terms);
  step("Confirm in your wallet to reseal the will");
  await send(s, codicil("amend", encrypted));
}

export async function mintTestUsdc(s: Session, step: Step) {
  step("Confirm in your wallet to receive 10,000 test USDC");
  await send(s, { address: USDC, abi: mintAbi, functionName: "mint", args: [s.address, 10_000n * 10n ** 6n] });
}

export async function shield(s: Session, amount: bigint, step: Step) {
  step("Confirm the approval, then the shielding");
  await s.sdk.createWrappedToken(CUSDC).shield(amount, {
    onApprovalSubmitted: () => step("Approved. Now confirm the shielding"),
    onShieldSubmitted: () => step("Shielding on BNB Chain"),
  });
}

export async function deposit(s: Session, amount: bigint, step: Step) {
  const token = s.sdk.createWrappedToken(CUSDC);
  if (!(await token.isOperator(s.address, CODICIL))) {
    step("Confirm once: let Codicil move your private USDC for the next hour");
    await token.setOperator(CODICIL, Math.floor(Date.now() / 1000) + 3600);
  }
  step("Encrypting the amount in your browser");
  const encrypted = await encryptAmount(s, amount);
  step("Confirm in your wallet to add it to the estate");
  await send(s, codicil("deposit", encrypted));
}

export async function withdraw(s: Session, amount: bigint, step: Step) {
  step("Encrypting the amount in your browser");
  const encrypted = await encryptAmount(s, amount);
  step("Confirm in your wallet to take it back");
  await send(s, codicil("withdraw", encrypted));
}

export async function simple(s: Session, action: "checkIn" | "revoke", step: Step) {
  step("Confirm in your wallet");
  await send(s, codicil(action));
}

export async function onEstate(s: Session, action: "giveNotice" | "open", owner: Address, step: Step) {
  step("Confirm in your wallet");
  await send(s, codicil(action, [owner]));
}

export async function claim(s: Session, owner: Address, step: Step): Promise<Hex> {
  step("Confirm in your wallet to ask the will");
  const receipt = await send(s, codicil("claim", [owner]));
  const [event] = parseEventLogs({ abi: codicilAbi, eventName: "Claimed", logs: receipt.logs });
  if (!event) throw new Error("The claim went through, but its receipt could not be read. Reload and try again.");
  return event.args.amount;
}

/** Waits until a request to unshield has been paid out, whoever sent the final transaction. */
async function released(requestId: Hex, forMs: number): Promise<boolean> {
  const end = Date.now() + forMs;
  while (Date.now() < end) {
    const waiting = await publicClient
      .readContract({ address: CUSDC, abi: unwrapAbi, functionName: "unwrapRequester", args: [requestId] })
      .catch(() => null);
    if (waiting === zeroAddress) return true;
    await new Promise((resolve) => setTimeout(resolve, 3_000));
  }
  return false;
}

/**
 * Anyone may send the final transaction of an unshield, and on BSC testnet a service usually does.
 * So give it a minute, and ask the person for a second confirmation only if nobody has.
 */
export async function unshieldAll(s: Session, step: Step) {
  const token = s.sdk.createWrappedToken(CUSDC);
  step("Confirm in your wallet to start converting");
  const { unwrapRequestId } = await token.unwrapAll();
  step("Zama is decrypting the amount. This can take a minute");
  if (await released(unwrapRequestId, isLocal ? 0 : 60_000)) return;
  step("Confirm in your wallet to release your public USDC");
  const finish = token.finalizeUnwrap(unwrapRequestId).catch((error: Error) => {
    if (error.name !== "UnshieldAlreadyFinalizedError") throw error;
  });
  const paidByOthers = released(unwrapRequestId, 600_000).then((paid) => (paid ? undefined : finish));
  await Promise.race([finish, paidByOthers]);
}

// ---------------------------------------------------------------- formatting

export const usd = (units: bigint) =>
  Number(formatUnits(units, DECIMALS)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;
export const percent = (bps: number) => `${(bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}%`;

export function parseAmount(text: string): bigint | null {
  if (!/^\d+(\.\d{1,6})?$/.test(text.trim())) return null;
  const value = parseUnits(text.trim(), DECIMALS);
  return value > 0n && value < 2n ** 64n ? value : null;
}

export function duration(seconds: number): string {
  const units: [number, string][] = [[86400, "day"], [3600, "hour"], [60, "minute"], [1, "second"]];
  const parts: string[] = [];
  let left = Math.max(0, Math.floor(seconds));
  for (const [size, name] of units) {
    const n = Math.floor(left / size);
    left %= size;
    if (n > 0) parts.push(`${n} ${name}${n === 1 ? "" : "s"}`);
    if (parts.length === 2) break;
  }
  return parts.join(" ") || "0 seconds";
}

export const validAddress = (text: string) => isAddress(text.trim()) && text.trim() !== zeroAddress;

const REASONS: Record<string, string> = {
  WillExists: "This wallet already has a will. Amend it instead.",
  NotActive: "This will is not active. It may have been revoked or already opened.",
  NotOpen: "This will has not been opened yet.",
  BadPeriod: "Those time limits are outside what this contract allows.",
  OwnerStillPresent: "The owner has not missed a check-in yet.",
  NoticeAlreadyGiven: "Notice has already been given.",
  NoticeNotGiven: "Notice has to be given before the will can open.",
  GraceNotOver: "The notice period is still running.",
};

export function explain(error: unknown): string {
  if (error instanceof BaseError) {
    if (error.walk((e) => e instanceof UserRejectedRequestError)) return "You declined it in your wallet. Nothing changed.";
    const revert = error.walk((e) => e instanceof ContractFunctionRevertedError);
    if (revert instanceof ContractFunctionRevertedError) {
      const reason = REASONS[revert.data?.errorName ?? ""];
      return reason ?? "The contract refused this and gave no reason. Nothing changed.";
    }
  }
  const text = error instanceof Error ? error.message : String(error);
  if (/reject|denied/i.test(text)) return "You declined it in your wallet. Nothing changed.";
  if (/insufficient funds|exceeds the balance/i.test(text)) return "This wallet needs a little test BNB to pay for gas.";
  if (/failed to fetch|timeout|network/i.test(text)) return "The network did not answer. Check your connection and try again.";
  if (/failed to decrypt/i.test(text)) return "This could not be decrypted yet. Wait a few seconds and try again.";
  if (/encryption failed/i.test(text)) return "Your browser could not encrypt this. Reload the page and try again.";
  return text.split("\n")[0]!.slice(0, 220);
}
