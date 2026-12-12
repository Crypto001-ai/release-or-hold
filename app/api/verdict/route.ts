import { PublicKey } from "@solana/web3.js";
import { collectActivity } from "@/lib/chain";
import { ATTRIBUTION } from "@/lib/copy";
import { checkToken } from "@/lib/coingecko";
import { decideSale, hasExactPayment } from "@/lib/decide";
import { explorerTx } from "@/lib/links";
import { json, readBody, tooLarge } from "@/lib/http";
import { parseAddress } from "@/lib/keys";
import { decimalToRaw } from "@/lib/money";
import { allowIp, clientIp } from "@/lib/rate-limit";
import { tokenByMint } from "@/lib/tokens";
import type { TokenFacts } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const recent = new Map<string, { at: number; body: unknown }>();

export async function POST(request: Request) {
  if (!allowIp(`verdict:${clientIp(request)}`, 40)) {
    return json({ error: "Too many checks. Wait a moment and try again.", attribution: ATTRIBUTION }, 429);
  }
  if (tooLarge(request)) return json({ error: "Request is too large." }, 413);
  const body = await readBody(request);
  if (!body) return json({ error: "Send a JSON sale." }, 400);

  const reference = typeof body.reference === "string" ? parseAddress(body.reference) : null;
  const vendor = typeof body.vendorWallet === "string" ? parseAddress(body.vendorWallet) : null;
  const expectedMint = typeof body.expectedMint === "string" ? body.expectedMint.trim() : "";
  const expectedAmount = typeof body.expectedAmount === "string" ? body.expectedAmount.trim() : "";
  const expectedNgn = typeof body.expectedNgn === "number" ? body.expectedNgn : Number(body.expectedNgn);
  const startedAt = typeof body.startedAt === "number" ? body.startedAt : Number(body.startedAt);

  if (!reference || !vendor || reference.equals(vendor) || !parseAddress(expectedMint)) {
    return json({ error: "The sale needs a reference, a vendor wallet, and a token address." }, 400);
  }
  const token = tokenByMint(expectedMint);
  const expectedRaw = token ? decimalToRaw(expectedAmount, token.decimals) : decimalToRaw(expectedAmount, 0);
  if (!expectedRaw) return json({ error: "The token amount is not valid." }, 400);
  if (!Number.isFinite(expectedNgn) || expectedNgn <= 0 || expectedNgn > 1_000_000_000) {
    return json({ error: "The naira amount is not valid." }, 400);
  }
  const now = Date.now();
  if (!Number.isFinite(startedAt) || startedAt > now + 2 * 60_000 || startedAt < now - 24 * 60 * 60_000) {
    return json({ error: "This sale session is not valid." }, 400);
  }

  const cacheKey = `${reference.toBase58()}:${vendor.toBase58()}:${expectedMint}:${expectedAmount}:${startedAt}`;
  const hit = recent.get(cacheKey);
  if (hit && now - hit.at < 2_000) return json(hit.body);

  try {
    const events = await collectActivity({
      reference: new PublicKey(reference.toBase58()),
      vendor: new PublicKey(vendor.toBase58()),
      startedAt,
    });
    let facts: TokenFacts | null = null;
    if (token && hasExactPayment(events, token, expectedRaw)) {
      facts = await checkToken(token.mint);
    }
    const decision = decideSale({ expectedMint, expectedRaw, facts, events });
    if (decision.verdict === "HOLD" && decision.suspiciousMint && parseAddress(decision.suspiciousMint)) {
      const other = await checkToken(decision.suspiciousMint);
      if (!other.unavailable) {
        if (other.notFound || !other.coingeckoCoinId) {
          decision.reason = "A different token arrived. CoinGecko does not list it. Do not release the goods.";
        } else if (other.honeypot === true) {
          decision.reason = "A different token arrived and CoinGecko flagged it as a honeypot. Do not release the goods.";
        } else if (/^[a-z0-9-]{1,80}$/.test(other.coingeckoCoinId)) {
          decision.reason = `A different token arrived (CoinGecko: ${other.coingeckoCoinId}). It is not this sale. Do not release the goods.`;
        }
      }
    }

    const payload = {
      verdict: decision.verdict,
      releaseGoods: decision.releaseGoods,
      reason: decision.reason,
      warnings: decision.warnings,
      signature: decision.signature,
      explorer: decision.signature ? explorerTx(decision.signature) : null,
      finality: decision.finality,
      viaPayLink: decision.viaPayLink,
      checks: decision.checks,
      expectedNgn,
      token: facts
        ? {
            coingeckoCoinId: facts.coingeckoCoinId,
            symbol: facts.symbol,
            name: facts.name,
            gtScore: facts.gtScore == null ? null : Math.round(facts.gtScore),
            honeypot: facts.honeypot,
            reserveUsd: facts.reserveUsd,
            pools: facts.pools,
            unavailable: facts.unavailable,
            notFound: facts.notFound,
          }
        : null,
      attribution: facts ? ATTRIBUTION : null,
      checkedAt: new Date().toISOString(),
    };
    recent.set(cacheKey, { at: Date.now(), body: payload });
    if (recent.size > 100) {
      const oldest = [...recent.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (oldest) recent.delete(oldest[0]);
    }
    return json(payload);
  } catch (error) {
    console.error("verdict rpc failed", error instanceof Error ? error.name : "error");
    return json({
      verdict: "WAIT",
      releaseGoods: false,
      reason: "Solana could not be reached just now. Do not release until this screen says RELEASE.",
      warnings: [],
      signature: null,
      explorer: null,
      finality: null,
      viaPayLink: false,
      checks: [],
      token: null,
      attribution: null,
      rpcError: true,
      checkedAt: new Date().toISOString(),
    });
  }
}
