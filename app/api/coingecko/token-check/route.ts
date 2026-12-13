import { isConfigurationError } from "@/lib/config";
import { ATTRIBUTION, STALE_NOTICE } from "@/lib/copy";
import { readToken } from "@/lib/coingecko";
import { inspectToken } from "@/lib/decide";
import { json } from "@/lib/http";
import { parseAddress } from "@/lib/keys";
import { formatUsdCompact } from "@/lib/money";
import { allowsSameOriginWrite } from "@/lib/same-origin";
import { isAcceptedMint } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  const mint = new URL(request.url).searchParams.get("mint")?.trim() ?? "";
  if (!parseAddress(mint) || !isAcceptedMint(mint)) {
    return json(
      { error: "Only USDC, USDT, SOL, JUP, and BONK can be checked.", ok: false, failSafe: "HOLD", attribution: ATTRIBUTION },
      400,
    );
  }

  let facts;
  let stale = false;
  try {
    const read = await readToken(mint, request);
    facts = read.facts;
    stale = read.stale;
  } catch (error) {
    if (isConfigurationError(error)) {
      return json(
        { error: "Live checks are unavailable right now.", ok: false, failSafe: "HOLD", attribution: ATTRIBUTION },
        503,
      );
    }
    console.error("token check failed", error instanceof Error ? error.name : "error");
    return json({ error: "CoinGecko could not be reached.", ok: false, failSafe: "HOLD", attribution: ATTRIBUTION }, 503);
  }
  const explained = inspectToken(facts);
  return json({
    mint,
    ok: explained.ok,
    unavailable: facts.unavailable,
    failSafe: explained.ok ? null : "HOLD",
    updatedAt: facts.updatedAt,
    attribution: ATTRIBUTION,
    identity: {
      coingeckoCoinId: facts.coingeckoCoinId,
      name: facts.name,
      symbol: facts.symbol,
      decimals: facts.decimals,
    },
    security: {
      gtScore: facts.gtScore == null ? null : Math.round(facts.gtScore),
      gtVerified: facts.gtVerified,
      honeypot: facts.honeypot,
      mintAuthority: facts.mintAuthority,
      freezeAuthority: facts.freezeAuthority,
    },
    liquidity: {
      reserveUsd: facts.reserveUsd,
      reserveText: facts.reserveUsd == null ? null : formatUsdCompact(facts.reserveUsd),
      pools: facts.pools,
    },
    issues: explained.issues,
    notes: explained.notes,
    source: facts.source,
    stale,
    notice: stale ? STALE_NOTICE : undefined,
  });
}
