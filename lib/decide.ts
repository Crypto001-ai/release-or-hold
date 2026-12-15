import { formatRaw, uiAtLeast } from "./money";
import { tokenByMint, type CatalogToken } from "./tokens";
import {
  emptyFacts,
  MIN_RESERVE_USD,
  type Check,
  type TokenFacts,
  type TransferEvent,
  type VerdictCode,
} from "./types";

export type SaleDecision = {
  verdict: VerdictCode;
  reason: string;
  warnings: string[];
  signature: string | null;
  finality: TransferEvent["finality"] | null;
  viaPayLink: boolean;
  checks: Check[];
  suspiciousMint: string | null;
  releaseGoods: boolean;
  terminal: boolean;
};

type Kind = "exact" | "short" | "over" | "other" | "unparsed" | "unreferenced" | "mismatch" | "ignore";

export const RATE_LOCK_REASON =
  "Rate lock ended before payment finalized. Confirm the current naira value or create a new pay link before releasing.";

export const UNREFERENCED_REASON =
  "Transfer arrived without this sale's pay link reference — verify manually before releasing";

type Classified = TransferEvent & { kind: Kind; suspiciousMint: string | null };

function amountKind(received: bigint, expected: bigint): "exact" | "short" | "over" {
  const diff = received > expected ? received - expected : expected - received;
  if (diff <= 1n) return "exact";
  if (expected > 0n && (diff * 10_000n) / expected <= 50n) return "exact";
  return received < expected ? "short" : "over";
}

function classify(event: TransferEvent, token: CatalogToken, expectedRaw: bigint): Classified {
  const base = { ...event, suspiciousMint: null as string | null };
  if (event.finality === "failed") return { ...base, kind: "ignore" };
  if (event.unparsed) {
    return { ...base, kind: event.viaReference ? "unparsed" : "ignore" };
  }

  let kind: Kind = "ignore";
  if (token.native) {
    const nativeKind = event.nativeLamports > 0n ? amountKind(event.nativeLamports, expectedRaw) : null;
    const wrapped = event.tokens.find((item) => item.mint === token.mint);
    const wrappedKind = wrapped ? amountKind(wrapped.raw, expectedRaw) : null;
    if (nativeKind === "exact" || wrappedKind === "exact") kind = "exact";
    else if (
      (nativeKind === "short" && uiAtLeast(event.nativeLamports, token.decimals, 0.01)) ||
      (wrapped && wrappedKind === "short" && uiAtLeast(wrapped.raw, token.decimals, 0.01))
    ) {
      kind = "short";
    } else if (
      (nativeKind === "over" && uiAtLeast(event.nativeLamports, token.decimals, 0.01)) ||
      (wrapped && wrappedKind === "over" && uiAtLeast(wrapped.raw, token.decimals, 0.01))
    ) {
      kind = "over";
    }
  } else {
    const hit = event.tokens.find((item) => item.mint === token.mint);
    if (hit) {
      const hitKind = amountKind(hit.raw, expectedRaw);
      if (hitKind === "exact") kind = "exact";
      else if (hitKind === "short" && uiAtLeast(hit.raw, token.decimals, 0.01)) kind = "short";
      else if (hitKind === "over" && uiAtLeast(hit.raw, token.decimals, 0.01)) kind = "over";
    }
  }

  if (kind === "exact" && !event.viaReference) return { ...base, kind: "unreferenced" };

  if (kind === "ignore") {
    for (const item of event.tokens) {
      if (item.mint === token.mint) continue;
      if (uiAtLeast(item.raw, item.decimals, 1)) {
        return { ...base, kind: "other", suspiciousMint: item.mint };
      }
    }
    if (!token.native && uiAtLeast(event.nativeLamports, 9, 0.05)) {
      return { ...base, kind: "other", suspiciousMint: null };
    }
    if (event.viaReference) return { ...base, kind: "mismatch" };
  }

  return { ...base, kind };
}

function rank(event: Classified): number {
  return (event.viaReference ? 10 : 0) + (event.finality === "finalized" ? 5 : 0);
}

export function saleSafe(facts: TokenFacts, token: CatalogToken): { ok: boolean; reason: string } {
  if (facts.unavailable) {
    return {
      ok: false,
      reason: "CoinGecko could not be reached and there is no fresh check saved. Do not release the goods. Try again.",
    };
  }
  if (facts.notFound || !facts.coingeckoCoinId) {
    return { ok: false, reason: "CoinGecko does not list this token. Do not release the goods." };
  }
  if (!token.coinIds.includes(facts.coingeckoCoinId)) {
    return {
      ok: false,
      reason: "CoinGecko does not recognize this as the official token. Do not release the goods.",
    };
  }
  if (facts.honeypot === true) {
    return { ok: false, reason: "CoinGecko flagged this token as a honeypot. Do not release the goods." };
  }
  if (facts.gtScore != null && facts.gtScore < 15) {
    return { ok: false, reason: "CoinGecko's trust score for this token is very low. Do not release the goods." };
  }
  if (facts.reserveUsd == null) {
    return {
      ok: false,
      reason: "CoinGecko did not return pool liquidity. Do not release the goods. Try again.",
    };
  }
  if (facts.reserveUsd < MIN_RESERVE_USD) {
    return { ok: false, reason: "The trading pools for this token are too thin. Do not release the goods." };
  }
  return { ok: true, reason: "The payment is finished and CoinGecko recognizes the token." };
}

export function inspectToken(facts: TokenFacts): { ok: boolean; issues: string[]; notes: string[] } {
  const notes: string[] = [];
  const issues: string[] = [];
  if (authorityOn(facts.mintAuthority)) notes.push("The issuer can still create more of this token.");
  if (authorityOn(facts.freezeAuthority)) notes.push("The issuer can freeze this token.");
  if (facts.honeypot === "unknown") notes.push("Honeypot detection is not available for this token.");

  if (facts.unavailable) {
    issues.push("CoinGecko could not be reached and there is no fresh check saved. Try again.");
  } else if (facts.notFound || !facts.coingeckoCoinId) {
    issues.push("CoinGecko does not list this token.");
  } else if (facts.honeypot === true) {
    issues.push("CoinGecko flagged this token as a honeypot.");
  } else if (facts.gtScore != null && facts.gtScore < 40) {
    issues.push("CoinGecko's trust score for this token is low.");
  } else if (facts.reserveUsd == null) {
    issues.push("CoinGecko did not return pool liquidity.");
  } else if (facts.reserveUsd < MIN_RESERVE_USD) {
    issues.push("The trading pools for this token are too thin.");
  }

  return { ok: issues.length === 0, issues, notes };
}

function authorityOn(value: string | null): boolean {
  if (!value) return false;
  const text = value.toLowerCase();
  return text !== "no" && text !== "none" && text !== "null" && text !== "disabled";
}

function amountPhrase(event: TransferEvent, token: CatalogToken): string | null {
  if (token.native && event.nativeLamports > 0n) {
    return `${formatRaw(event.nativeLamports, token.decimals)} ${token.symbol}`;
  }
  const hit = event.tokens.find((item) => item.mint === token.mint);
  if (!hit) return null;
  return `${formatRaw(hit.raw, token.decimals)} ${token.symbol}`;
}

export function hasExactPayment(
  events: TransferEvent[],
  token: CatalogToken,
  expectedRaw: bigint,
): boolean {
  return events.some((event) => classify(event, token, expectedRaw).kind === "exact");
}

function lockEnded(now: number, expiresAt: number): boolean {
  return Number.isFinite(now) && Number.isFinite(expiresAt) && now > expiresAt;
}

function finalizedBeforeExpiry(event: TransferEvent, expiresAt: number): boolean {
  return event.blockTime != null && event.blockTime * 1000 <= expiresAt;
}

export function decideSale(input: {
  expectedMint: string;
  expectedRaw: bigint;
  facts: TokenFacts | null;
  events: TransferEvent[];
  now: number;
  expiresAt: number;
}): SaleDecision {
  const token = tokenByMint(input.expectedMint);
  if (!token) {
    return finish({
      verdict: "HOLD",
      reason: "This sale is not for an accepted token (USDC, USDT, SOL, JUP, or BONK). Do not release the goods.",
      warnings: [],
      signature: null,
      finality: null,
      viaPayLink: false,
      suspiciousMint: null,
      checks: checks({ payment: "fail", finished: "skip", amount: "fail", gecko: "skip" }),
    });
  }

  const classified = input.events.map((event) => classify(event, token, input.expectedRaw));
  const exact = classified
    .filter((event) => event.kind === "exact" && event.viaReference)
    .sort((a, b) => rank(b) - rank(a));
  const unreferenced = classified.filter((event) => event.kind === "unreferenced");
  const short = classified.filter((event) => event.kind === "short");
  const over = classified.filter((event) => event.kind === "over");
  const other = classified.filter((event) => event.kind === "other");
  const unparsed = classified.filter((event) => event.kind === "unparsed");
  const mismatch = classified.filter((event) => event.kind === "mismatch");
  const best = exact[0] ?? null;
  const warning = other.length > 0 ? ["Another token also arrived. Ignore it and follow this card."] : [];
  const expectedText = `${formatRaw(input.expectedRaw, token.decimals)} ${token.symbol}`;

  if (best) {
    const facts = input.facts ?? emptyFacts({ unavailable: true });
    const gate = saleSafe(facts, token);
    if (!gate.ok) {
      return finish({
        verdict: "HOLD",
        reason: gate.reason,
        warnings: warning,
        signature: best.signature,
        finality: best.finality,
        viaPayLink: best.viaReference,
        suspiciousMint: other[0]?.suspiciousMint ?? null,
        checks: checks({
          payment: "pass",
          finished: best.finality === "finalized" ? "pass" : "wait",
          amount: "pass",
          gecko: "fail",
        }),
      });
    }
    if (best.finality !== "finalized") {
      if (lockEnded(input.now, input.expiresAt)) {
        return finish({
          verdict: "HOLD",
          reason: RATE_LOCK_REASON,
          warnings: warning,
          signature: best.signature,
          finality: best.finality,
          viaPayLink: true,
          suspiciousMint: null,
          checks: checks({ payment: "pass", finished: "fail", amount: "pass", gecko: "pass" }),
        });
      }
      return finish({
        verdict: "WAIT",
        reason: "Payment seen. Solana has not finished it yet. Do not hand over the goods.",
        warnings: warning,
        signature: best.signature,
        finality: best.finality,
        viaPayLink: best.viaReference,
        suspiciousMint: other[0]?.suspiciousMint ?? null,
        checks: checks({ payment: "pass", finished: "wait", amount: "pass", gecko: "pass" }),
      });
    }
    if (lockEnded(input.now, input.expiresAt) && !finalizedBeforeExpiry(best, input.expiresAt)) {
      return finish({
        verdict: "HOLD",
        reason: RATE_LOCK_REASON,
        warnings: warning,
        signature: best.signature,
        finality: best.finality,
        viaPayLink: true,
        suspiciousMint: null,
        checks: checks({ payment: "pass", finished: "fail", amount: "pass", gecko: "pass" }),
      });
    }
    return finish({
      verdict: "RELEASE",
      reason: gate.reason,
      warnings: warning,
      signature: best.signature,
      finality: best.finality,
      viaPayLink: best.viaReference,
      suspiciousMint: other[0]?.suspiciousMint ?? null,
      checks: checks({ payment: "pass", finished: "pass", amount: "pass", gecko: "pass" }),
    });
  }

  if (unreferenced.length > 0) {
    const event = unreferenced[0];
    return finish({
      verdict: "HOLD",
      reason: UNREFERENCED_REASON,
      warnings: [],
      signature: event.signature,
      finality: event.finality,
      viaPayLink: false,
      suspiciousMint: null,
      checks: checks({ payment: "fail", finished: "skip", amount: "pass", gecko: "skip" }),
    });
  }

  if (unparsed.length > 0) {
    const event = unparsed[0];
    return finish({
      verdict: "WAIT",
      reason: "A payment was seen, but Solana has not finished publishing it. Do not hand over the goods.",
      warnings: warning,
      signature: event.signature,
      finality: event.finality,
      viaPayLink: event.viaReference,
      suspiciousMint: null,
      checks: checks({ payment: "wait", finished: "wait", amount: "skip", gecko: "skip" }),
    });
  }

  const wrongAmount = short[0] ?? over[0] ?? null;
  if (wrongAmount) {
    const seen = amountPhrase(wrongAmount, token);
    return finish({
      verdict: "HOLD",
      reason: seen
        ? `The amount that arrived (${seen}) does not match this sale (${expectedText}). Do not release the goods.`
        : `The amount that arrived does not match this sale (${expectedText}). Do not release the goods.`,
      warnings: warning,
      signature: wrongAmount.signature,
      finality: wrongAmount.finality,
      viaPayLink: wrongAmount.viaReference,
      suspiciousMint: null,
      checks: checks({ payment: "pass", finished: "skip", amount: "fail", gecko: "skip" }),
    });
  }

  if (other.length > 0) {
    return finish({
      verdict: "HOLD",
      reason: "A different token arrived. It is not this sale. Do not release the goods.",
      warnings: [],
      signature: other[0].signature,
      finality: other[0].finality,
      viaPayLink: other[0].viaReference,
      suspiciousMint: other[0].suspiciousMint,
      checks: checks({ payment: "fail", finished: "skip", amount: "fail", gecko: "skip" }),
    });
  }

  if (mismatch.length > 0) {
    return finish({
      verdict: "HOLD",
      reason: "The pay link was used, but the payment did not match this sale. Do not release the goods.",
      warnings: [],
      signature: mismatch[0].signature,
      finality: mismatch[0].finality,
      viaPayLink: true,
      suspiciousMint: null,
      checks: checks({ payment: "fail", finished: "skip", amount: "fail", gecko: "skip" }),
    });
  }

  const failedAttempt = input.events.some((event) => event.viaReference && event.finality === "failed");
  if (failedAttempt) {
    return finish({
      verdict: "WAIT",
      reason: "A payment attempt failed on Solana. Ask the buyer to try again. Do not hand over the goods.",
      warnings: [],
      signature: null,
      finality: "failed",
      viaPayLink: true,
      suspiciousMint: null,
      checks: checks({ payment: "wait", finished: "skip", amount: "skip", gecko: "skip" }),
    });
  }

  return finish({
    verdict: "WAIT",
    reason: "No payment has arrived yet.",
    warnings: [],
    signature: null,
    finality: null,
    viaPayLink: false,
    suspiciousMint: null,
    checks: checks({ payment: "wait", finished: "skip", amount: "skip", gecko: "skip" }),
  });
}

function finish(decision: Omit<SaleDecision, "releaseGoods" | "terminal">): SaleDecision {
  const retry = /try again|could not be reached/i.test(decision.reason);
  return {
    ...decision,
    releaseGoods: decision.verdict === "RELEASE",
    terminal: decision.verdict === "RELEASE" || (decision.verdict === "HOLD" && !retry),
  };
}

function checks(states: { payment: Check["state"]; finished: Check["state"]; amount: Check["state"]; gecko: Check["state"] }): Check[] {
  return [
    { label: "Payment", state: states.payment },
    { label: "Solana finished", state: states.finished },
    { label: "Amount matches", state: states.amount },
    { label: "CoinGecko check", state: states.gecko },
  ];
}
