import { PublicKey } from "@solana/web3.js";
import { collectActivity } from "@/lib/chain";
import { BusyError, takePollBudget } from "@/lib/budget";
import { isConfigurationError, requireServerSecrets } from "@/lib/config";
import { ATTRIBUTION } from "@/lib/copy";
import { checkToken } from "@/lib/coingecko";
import { decideSale, hasExactPayment } from "@/lib/decide";
import { explorerTx } from "@/lib/links";
import { json, readBody, tooLarge } from "@/lib/http";
import { allowsSameOriginWrite } from "@/lib/same-origin";
import { parseAddress } from "@/lib/keys";
import { decimalToRaw } from "@/lib/money";
import { getStoredSale, markSalePaid } from "@/lib/sales";
import { isAcceptedMint, tokenByMint } from "@/lib/tokens";
import type { TokenFacts } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const recent = new Map<string, { at: number; body: unknown }>();

function busyHold() {
  return json({
    verdict: "HOLD",
    releaseGoods: false,
    terminal: false,
    reason: "Solana is busy right now. Do not release the goods.",
    warnings: [],
    signature: null,
    explorer: null,
    finality: null,
    viaPayLink: false,
    checks: [],
    token: null,
    attribution: null,
    checkedAt: new Date().toISOString(),
  });
}

export async function POST(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  if (tooLarge(request)) return json({ error: "Request is too large." }, 413);
  const body = await readBody(request);
  if (!body || typeof body.saleId !== "string") return json({ error: "Send a sale id." }, 400);
  const sale = await getStoredSale(body.saleId);
  if (!sale) return json({ error: "Payment link not found." }, 404);
  if (sale.status === "paid" && sale.paidSignature) {
    return json({
      verdict: "RELEASE",
      releaseGoods: true,
      terminal: true,
      reason: "This payment was already completed.",
      warnings: [],
      signature: sale.paidSignature,
      explorer: explorerTx(sale.paidSignature),
      finality: "finalized",
      viaPayLink: true,
      checks: [],
      token: null,
      attribution: null,
      checkedAt: new Date().toISOString(),
    });
  }
  const reference = parseAddress(sale.reference);
  const vendor = parseAddress(sale.vendorWallet);
  const expectedMint = sale.mint;
  const expectedAmount = sale.tokenAmount;
  const expectedNgn = sale.ngnAmount;
  const startedAt = sale.startedAt;
  const expiresAt = sale.expiresAt;
  if (!reference || !vendor) return json({ error: "This sale is damaged." }, 500);
  const token = tokenByMint(expectedMint);
  const expectedRaw = token ? decimalToRaw(expectedAmount, token.decimals) : null;
  if (!expectedRaw) return json({ error: "This sale amount is not valid." }, 500);
  const now = Date.now();

  const cacheKey = sale.id;
  const hit = recent.get(cacheKey);
  if (hit && now - hit.at < 2_000) return json(hit.body);
  if (!(await takePollBudget(request, "verdict", sale.id, 24, 30, 1200))) {
    if (hit && now - hit.at < 60_000) return json(hit.body);
    return busyHold();
  }

  try {
    requireServerSecrets();
    const events = await collectActivity({
      reference: new PublicKey(reference.toBase58()),
      vendor: new PublicKey(vendor.toBase58()),
      startedAt,
    });
    let facts: TokenFacts | null = null;
    if (token && hasExactPayment(events, token, expectedRaw)) {
      facts = await checkToken(token.mint, request);
    }
    const decision = decideSale({ expectedMint, expectedRaw, facts, events, now: Date.now(), expiresAt });
    if (decision.verdict === "RELEASE" && decision.signature) {
      await markSalePaid(sale.id, decision.signature, Date.now());
    }
    if (decision.verdict === "HOLD" && decision.suspiciousMint && isAcceptedMint(decision.suspiciousMint)) {
      const other = await checkToken(decision.suspiciousMint, request);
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
      terminal: decision.terminal,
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
    if (error instanceof BusyError) return busyHold();
    if (isConfigurationError(error)) {
      return json({
        verdict: "HOLD",
        releaseGoods: false,
        reason: "This check is not configured. Do not release the goods.",
        terminal: true,
        warnings: [],
        signature: null,
        explorer: null,
        finality: null,
        viaPayLink: false,
        checks: [],
        token: null,
        attribution: null,
        checkedAt: new Date().toISOString(),
      });
    }
    console.error("verdict rpc failed", error instanceof Error ? error.name : "error");
    return json({
      verdict: "HOLD",
      releaseGoods: false,
      reason: "Solana could not be reached just now. Do not release the goods.",
      terminal: false,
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
