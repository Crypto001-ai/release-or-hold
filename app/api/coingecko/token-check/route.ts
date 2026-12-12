import { ATTRIBUTION } from "@/lib/copy";
import { checkToken } from "@/lib/coingecko";
import { inspectToken } from "@/lib/decide";
import { json } from "@/lib/http";
import { parseAddress } from "@/lib/keys";
import { allowIp, clientIp } from "@/lib/rate-limit";
import { formatUsdCompact } from "@/lib/money";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!allowIp(`token:${clientIp(request)}`, 20)) {
    return json({ error: "Too many token checks. Wait a moment and try again.", attribution: ATTRIBUTION }, 429);
  }
  const mint = new URL(request.url).searchParams.get("mint")?.trim() ?? "";
  if (!parseAddress(mint)) {
    return json({ error: "Pass a Solana token address in the mint query.", attribution: ATTRIBUTION }, 400);
  }

  const facts = await checkToken(mint);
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
  });
}
