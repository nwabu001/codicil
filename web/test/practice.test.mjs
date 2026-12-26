import assert from "node:assert/strict";
import { test } from "node:test";
import { GRACE, INTERVAL, canOpen, legacy, missed, play, start } from "../src/practice.ts";

const run = (from, ...moves) => moves.reduce(play, from);
const wait = (days) => ({ type: "wait", days });
const claim = (who) => ({ type: "claim", who });
const sealed = play(start, { type: "seal", estate: 240_000_000_000n, daughter: 3_000, son: 2_000 });
const noticed = run(sealed, wait(INTERVAL + 1), { type: "notice" });
const open = run(noticed, wait(GRACE + 1), { type: "open" });

test("notice needs a missed check-in, and a check-in cancels it", () => {
  assert.equal(missed(play(sealed, wait(INTERVAL))), false);
  assert.equal(play(sealed, { type: "notice" }).noticeAt, null);
  assert.notEqual(noticed.noticeAt, null);
  assert.equal(play(noticed, { type: "checkIn" }).noticeAt, null);
});

test("the will opens only after the grace period, and opening is final", () => {
  assert.equal(canOpen(play(noticed, wait(GRACE))), false);
  assert.equal(play(noticed, { type: "open" }).stage, "active");
  assert.equal(open.stage, "open");
  assert.equal(play(open, { type: "checkIn" }), open);
});

test("heirs are paid once, strangers get zero, nobody is paid early", () => {
  assert.deepEqual(play(sealed, claim("son")).paid, {});
  const all = run(open, claim("stranger"), claim("daughter"), claim("son"), claim("partner"));
  assert.deepEqual(all.paid, { stranger: 0n, daughter: 72_000_000_000n, son: 48_000_000_000n, partner: 120_000_000_000n });
  assert.equal(play(all, claim("son")), all);
});

test("the whole estate is always paid out", () => {
  for (let i = 0; i < 5_000; i++) {
    const daughter = Math.floor(Math.random() * 10_001);
    const son = Math.floor(Math.random() * (10_001 - daughter));
    const p = { ...open, estate: BigInt(Math.floor(Math.random() * 1e13)), bps: { daughter, son } };
    assert.ok(legacy(p, "partner") >= 0n);
    assert.equal(legacy(p, "partner") + legacy(p, "daughter") + legacy(p, "son"), p.estate);
  }
});
