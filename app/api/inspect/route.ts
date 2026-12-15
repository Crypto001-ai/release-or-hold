import { BusyError, takeClientBudget } from "@/lib/budget";
import { inspectSignature } from "@/lib/chain";
import { isConfigurationError, requireServerSecrets } from "@/lib/config";
import { ATTRIBUTION } from "@/lib/copy";
import { checkToken } from "@/lib/coingecko";
import { inspectToken } from "@/lib/decide";
import { explorerTx } from "@/lib/links";
import { json, readBody, tooLarge } from "@/lib/http";
import { allowsSameOriginWrite } from "@/lib/same-origin";
import { classifyCandidate } from "@/lib/keys";
import { formatRaw, formatUsdCompact } from "@/lib/money";
import { isAcceptedMint } from "@/lib/tokens";
import type { TokenFacts, VerdictCode } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function publicToken(facts: TokenFacts, explained: ReturnType<typeof inspectToken>) {
  return {
    coingeckoCoinId: facts.coingeckoCoinId,
    name: facts.name,
    symbol: facts.symbol,
    decimals: facts.decimals,
    gtScore: facts.gtScore == null ? null : Math.round(facts.gtScore),
    gtVerified: facts.gtVerified,
    honeypot: facts.honeypot,
    mintAuthority: facts.mintAuthority,
    freezeAuthority: facts.freezeAuthority,
    reserveUsd: facts.reserveUsd,
    reserveText: facts.reserveUsd == null ? null : formatUsdCompact(facts.reserveUsd),
    pools: facts.pools,
    unavailable: facts.unavailable,
    notFound: facts.notFound,
    ok: explained.ok,
    issues: explained.issues,
    notes: explained.notes,
  };
}

export async function POST(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  if (tooLarge(request)) return json({ error: "Request is too large." }, 413);
  const body = await readBody(request);
  const raw = body?.query ?? body?.mint ?? body?.signature;
  if (typeof raw !== "string") return json({ error: "Paste a token address or a transaction signature." }, 400);
  const candidate = classifyCandidate(raw);
  if (!candidate) return json({ error: "That is not a Solana token address or transaction signature." }, 400);
  if (candidate.type === "address" && !isAcceptedMint(candidate.value)) {
    return json({
      kind: "mint",
      query: candidate.value,
      verdict: "HOLD",
      tone: "bad",
      releaseGoods: false,
      reason: "Only USDC, USDT, SOL, JUP, and BONK can be checked.",
      token: null,
      transaction: null,
      attribution: ATTRIBUTION,
      checkedAt: new Date().toISOString(),
    });
  }
  if (!(await takeClientBudget(request, "inspect", 8, 80))) {
    return json({ error: "Too many checks from this network. Wait a moment." }, 429);
  }
  try {
    requireServerSecrets();
  } catch (error) {
    const configured = isConfigurationError(error);
    return json(
      {
        kind: candidate.type === "address" ? "mint" : "signature",
        query: candidate.value,
        verdict: "HOLD",
        tone: "bad",
        releaseGoods: false,
        reason: configured
          ? "This check is not configured. Do not release the goods."
          : "This check could not be completed. Do not release the goods.",
        token: null,
        transaction: null,
        attribution: ATTRIBUTION,
        checkedAt: new Date().toISOString(),
      },
      configured ? 503 : 500,
    );
  }

  if (candidate.type === "address") {
    const facts = await checkToken(candidate.value, request);
    const explained = inspectToken(facts);
    const verdict: VerdictCode = explained.ok ? "WAIT" : "HOLD";
    const reason = explained.ok
      ? "CoinGecko lists this token and the pools are deep. This is not a payment, so do not release goods from this screen."
      : explained.issues[0] ?? "Do not treat this token as safe.";
    return json({
      kind: "mint",
      query: candidate.value,
      verdict,
      tone: explained.ok ? "listed" : "bad",
      releaseGoods: false,
      reason,
      token: publicToken(facts, explained),
      transaction: null,
      attribution: ATTRIBUTION,
      checkedAt: new Date().toISOString(),
    });
  }

  try {
    const inspected = await inspectSignature(candidate.value);
    if (!inspected.found) {
      return json({
        kind: "signature",
        query: candidate.value,
        verdict: "HOLD",
        tone: "bad",
        releaseGoods: false,
        reason: "No transaction with that signature was found on Solana mainnet.",
        token: null,
        transaction: {
          signature: candidate.value,
          explorer: explorerTx(candidate.value),
          finality: "unknown",
          failed: false,
          movements: [],
        },
        attribution: ATTRIBUTION,
        checkedAt: new Date().toISOString(),
      });
    }

    const primary = inspected.movements.find((movement) => movement.kind === "token" && movement.mint);
    const facts = primary?.mint && isAcceptedMint(primary.mint) ? await checkToken(primary.mint, request) : null;
    const explained = facts ? inspectToken(facts) : null;
    let verdict: VerdictCode = "WAIT";
    let tone: "bad" | "pending" | "final" = "pending";
    let reason = "This transaction is not finished on Solana yet.";
    if (inspected.failed) {
      verdict = "HOLD";
      tone = "bad";
      reason = "This transaction failed on Solana.";
    } else if (explained && !explained.ok) {
      verdict = "HOLD";
      tone = "bad";
      reason = explained.issues[0] ?? "CoinGecko does not clear the token in this transaction.";
    } else if (inspected.finality === "finalized") {
      verdict = "WAIT";
      tone = "final";
      reason = facts
        ? "This transaction is finalized and CoinGecko lists the token. It is not tied to a sale, so this screen will not say RELEASE."
        : "This transaction is finalized. It is not tied to a sale, so this screen will not say RELEASE.";
    }

    return json({
      kind: "signature",
      query: candidate.value,
      verdict,
      tone,
      releaseGoods: false,
      reason,
      token: facts && explained ? publicToken(facts, explained) : null,
      transaction: {
        signature: candidate.value,
        explorer: explorerTx(candidate.value),
        finality: inspected.finality,
        failed: inspected.failed,
        movements: inspected.movements.map((movement) => ({
          kind: movement.kind,
          owner: movement.owner,
          mint: movement.mint,
          amount: movement.mint
            ? formatRaw(BigInt(movement.amount), movement.decimals)
            : formatRaw(BigInt(movement.amount), 9),
          decimals: movement.decimals,
        })),
      },
      attribution: ATTRIBUTION,
      checkedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof BusyError) {
      return json(
        {
          kind: "signature",
          query: candidate.value,
          verdict: "HOLD",
          tone: "bad",
          releaseGoods: false,
          reason: "Solana is busy right now. Nothing was cleared. Try again.",
          token: null,
          transaction: null,
          attribution: ATTRIBUTION,
          checkedAt: new Date().toISOString(),
        },
        503,
      );
    }
    console.error("inspect rpc failed", error instanceof Error ? error.name : "error");
    return json(
      {
        kind: "signature",
        query: candidate.value,
        verdict: "HOLD",
        tone: "bad",
        releaseGoods: false,
        reason: "Solana could not be reached. Nothing was cleared. Try again.",
        token: null,
        transaction: null,
        attribution: ATTRIBUTION,
        checkedAt: new Date().toISOString(),
      },
      503,
    );
  }
}
