/**
 * The rules of Codicil.sol, replayed in the browser for people without a wallet.
 * Nothing here touches a chain and nothing is encrypted. The amounts follow the contract's arithmetic:
 * each named heir gets estate * share / 10,000 rounded down, and the partner in slot 0 gets the rest.
 */
export const INTERVAL = 90;
export const GRACE = 14;

export const PEOPLE = {
  partner: { name: "Your partner", wallet: "0x8c1F…04aE" },
  daughter: { name: "Your daughter", wallet: "0x27Bd…9F31" },
  son: { name: "Your son", wallet: "0xE650…7c2B" },
  stranger: { name: "A stranger", wallet: "0x41aA…D85e" },
} as const;
export type Person = keyof typeof PEOPLE;
export const YOU = "0xF07c…62D9";

/** One line of the public record. `sealed` marks an amount that exists on chain but is encrypted. */
export type Entry = { day: number; text: string; sealed?: boolean };

export type Practice = {
  stage: "draft" | "active" | "open";
  day: number;
  lastSeen: number;
  noticeAt: number | null;
  estate: bigint;
  bps: { daughter: number; son: number };
  paid: Partial<Record<Person, bigint>>;
  record: Entry[];
};

export type Move =
  | { type: "seal"; estate: bigint; daughter: number; son: number }
  | { type: "checkIn" }
  | { type: "wait"; days: number }
  | { type: "notice" }
  | { type: "open" }
  | { type: "claim"; who: Person }
  | { type: "reset" };

export const start: Practice = {
  stage: "draft",
  day: 0,
  lastSeen: 0,
  noticeAt: null,
  estate: 0n,
  bps: { daughter: 0, son: 0 },
  paid: {},
  record: [],
};

export const missed = (p: Practice) => p.day > p.lastSeen + INTERVAL;
export const canOpen = (p: Practice) => p.noticeAt !== null && p.day > p.noticeAt + GRACE;

export function legacy(p: Practice, who: Person): bigint {
  const part = (bps: number) => (p.estate * BigInt(bps)) / 10_000n;
  if (who === "stranger") return 0n;
  if (who === "partner") return p.estate - part(p.bps.daughter) - part(p.bps.son);
  return part(p.bps[who]);
}

export function play(p: Practice, move: Move): Practice {
  const log = (...entries: Omit<Entry, "day">[]) => [...p.record, ...entries.map((e) => ({ ...e, day: p.day }))];
  switch (move.type) {
    case "reset":
      return start;
    case "seal":
      if (p.stage !== "draft" || move.daughter + move.son > 10_000) return p;
      return {
        ...p,
        stage: "active",
        estate: move.estate,
        bps: { daughter: move.daughter, son: move.son },
        record: log(
          { text: `${YOU} sealed a will. Check-in every ${INTERVAL} days, ${GRACE} days' notice` },
          { text: `${YOU} added money`, sealed: true },
        ),
      };
    case "wait":
      return p.stage === "active" ? { ...p, day: p.day + move.days } : p;
    case "checkIn":
      if (p.stage !== "active") return p;
      return { ...p, lastSeen: p.day, noticeAt: null, record: log({ text: `${YOU} checked in` }) };
    case "notice":
      if (p.stage !== "active" || !missed(p) || p.noticeAt !== null) return p;
      return { ...p, noticeAt: p.day, record: log({ text: "Notice was given" }) };
    case "open":
      if (p.stage !== "active" || !canOpen(p)) return p;
      return { ...p, stage: "open", record: log({ text: "The will was opened" }) };
    case "claim":
      if (p.stage !== "open" || p.paid[move.who] !== undefined) return p;
      return {
        ...p,
        paid: { ...p.paid, [move.who]: legacy(p, move.who) },
        record: log({ text: `${PEOPLE[move.who].wallet} claimed and was paid`, sealed: true }),
      };
  }
}
