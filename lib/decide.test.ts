import assert from "node:assert/strict";
import { test } from "node:test";
import { decideSale } from "./decide";
import { TOKENS } from "./tokens";
import { emptyFacts, type TokenFacts, type TransferEvent } from "./types";

const usdc = TOKENS.USDC;
const expectedRaw = 10_000_000n;
const now = 1_700_000_000_000;
const expiresAt = now + 10 * 60 * 1000;

function facts(overrides: Partial<TokenFacts> = {}): TokenFacts {
  return emptyFacts({
    coingeckoCoinId: "usd-coin",
    name: "USD Coin",
    symbol: "USDC",
    decimals: 6,
    gtScore: 79,
    gtVerified: true,
    honeypot: "unknown",
    reserveUsd: 296_000_000,
    updatedAt: "2026-12-12T00:00:00.000Z",
    source: "coingecko",
    ...overrides,
  });
}

function event(overrides: Partial<TransferEvent> = {}): TransferEvent {
  return {
    signature: "sig",
    viaReference: true,
    finality: "finalized",
    blockTime: Math.floor(now / 1000) - 20,
    nativeLamports: 0n,
    tokens: [{ mint: usdc.mint, raw: expectedRaw, decimals: 6 }],
    unparsed: false,
    ...overrides,
  };
}

function sale(events: TransferEvent[], tokenFacts: TokenFacts | null = facts(), mint = usdc.mint) {
  return decideSale({ expectedMint: mint, expectedRaw, facts: tokenFacts, events, now, expiresAt });
}

test("no activity waits and does not release", () => {
  const decision = sale([]);
  assert.equal(decision.verdict, "WAIT");
  assert.equal(decision.releaseGoods, false);
  assert.equal(decision.signature, null);
});

test("finalized exact payment with a real CoinGecko check releases", () => {
  const decision = sale([event()]);
  assert.equal(decision.verdict, "RELEASE");
  assert.equal(decision.releaseGoods, true);
  assert.match(decision.reason, /CoinGecko/);
});

test("confirmed but unfinished payment waits", () => {
  const decision = sale([event({ finality: "confirmed" })]);
  assert.equal(decision.verdict, "WAIT");
  assert.match(decision.reason, /not finished/i);
});

test("unreachable CoinGecko never releases", () => {
  const decision = sale([event()], facts({ unavailable: true, coingeckoCoinId: null, reserveUsd: null }));
  assert.equal(decision.verdict, "HOLD");
  assert.match(decision.reason, /try again/i);
});

test("honeypot, wrong identity, thin pools, and a broken trust score hold", () => {
  assert.equal(sale([event()], facts({ honeypot: true })).verdict, "HOLD");
  assert.equal(sale([event()], facts({ coingeckoCoinId: "not-usd-coin" })).verdict, "HOLD");
  assert.equal(sale([event()], facts({ reserveUsd: 100 })).verdict, "HOLD");
  assert.equal(sale([event()], facts({ gtScore: 5 })).verdict, "HOLD");
  assert.equal(sale([event()], facts({ notFound: true, coingeckoCoinId: null })).verdict, "HOLD");
});

test("unknown honeypot status still releases an official liquid token", () => {
  assert.equal(sale([event()], facts({ honeypot: "unknown" })).verdict, "RELEASE");
});

test("a short payment holds", () => {
  const decision = sale([
    event({ tokens: [{ mint: usdc.mint, raw: 1_000_000n, decimals: 6 }] }),
  ]);
  assert.equal(decision.verdict, "HOLD");
  assert.match(decision.reason, /does not match/);
});

test("a different token holds, dust does not", () => {
  const scam = sale([
    event({
      viaReference: false,
      tokens: [{ mint: "FakeMint11111111111111111111111111111111111", raw: 5_000_000n, decimals: 6 }],
    }),
  ]);
  assert.equal(scam.verdict, "HOLD");
  assert.ok(scam.suspiciousMint);

  const dust = sale([
    event({
      viaReference: false,
      tokens: [{ mint: "FakeMint11111111111111111111111111111111111", raw: 10n, decimals: 6 }],
    }),
  ]);
  assert.equal(dust.verdict, "WAIT");
});

test("a good finalized payment still releases when another token also arrived", () => {
  const decision = sale([
    event(),
    event({
      signature: "other",
      viaReference: false,
      tokens: [{ mint: "FakeMint11111111111111111111111111111111111", raw: 5_000_000n, decimals: 6 }],
    }),
  ]);
  assert.equal(decision.verdict, "RELEASE");
  assert.equal(decision.warnings.length, 1);
});

test("an unofficial mint never releases", () => {
  const decision = sale(
    [event({ tokens: [{ mint: "NotOfficial1111111111111111111111111111111", raw: expectedRaw, decimals: 6 }] })],
    facts(),
    "NotOfficial1111111111111111111111111111111",
  );
  assert.equal(decision.verdict, "HOLD");
  assert.equal(decision.releaseGoods, false);
});

test("native SOL and wrapped SOL can both clear a SOL sale", () => {
  const solFacts = facts({ coingeckoCoinId: "wrapped-solana", symbol: "SOL", decimals: 9, reserveUsd: 10_000_000 });
  const native = decideSale({
    expectedMint: TOKENS.SOL.mint,
    expectedRaw: 1_000_000_000n,
    facts: solFacts,
    events: [event({ nativeLamports: 1_000_000_000n, tokens: [] })],
    now,
    expiresAt,
  });
  const wrapped = decideSale({
    expectedMint: TOKENS.SOL.mint,
    expectedRaw: 1_000_000_000n,
    facts: solFacts,
    events: [event({ tokens: [{ mint: TOKENS.SOL.mint, raw: 1_000_000_000n, decimals: 9 }] })],
    now,
    expiresAt,
  });
  assert.equal(native.verdict, "RELEASE");
  assert.equal(wrapped.verdict, "RELEASE");
});

test("a matching transfer without the pay-link reference never releases", () => {
  const decision = sale([event({ viaReference: false, signature: "manual" })]);
  assert.equal(decision.verdict, "HOLD");
  assert.equal(decision.releaseGoods, false);
  assert.match(decision.reason, /pay link reference/i);
});

test("an expired rate lock holds unless the pay-link payment was already finalized", () => {
  const expired = decideSale({
    expectedMint: usdc.mint,
    expectedRaw,
    facts: facts(),
    events: [event({ finality: "confirmed", blockTime: Math.floor(now / 1000) })],
    now: expiresAt + 1_000,
    expiresAt,
  });
  assert.equal(expired.verdict, "HOLD");
  assert.match(expired.reason, /Rate lock ended/i);

  const late = decideSale({
    expectedMint: usdc.mint,
    expectedRaw,
    facts: facts(),
    events: [event({ blockTime: Math.floor((expiresAt + 5_000) / 1000) })],
    now: expiresAt + 10_000,
    expiresAt,
  });
  assert.equal(late.verdict, "HOLD");

  const inTime = decideSale({
    expectedMint: usdc.mint,
    expectedRaw,
    facts: facts(),
    events: [event({ blockTime: Math.floor((expiresAt - 5_000) / 1000) })],
    now: expiresAt + 10_000,
    expiresAt,
  });
  assert.equal(inTime.verdict, "RELEASE");
  assert.equal(inTime.releaseGoods, true);
});

test("a pay-link transaction that does not pay the sale holds", () => {
  const decision = sale([event({ nativeLamports: 0n, tokens: [] })]);
  assert.equal(decision.verdict, "HOLD");
  assert.match(decision.reason, /pay link/i);
});
