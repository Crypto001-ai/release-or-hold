import "server-only";

import { Keypair } from "@solana/web3.js";
import { sql } from "./db";
import { getPrices } from "./coingecko";
import { parseAddress } from "./keys";
import { formatRateParam, formatRaw, ngnToTokenRaw, streetNgnPerToken } from "./money";
import {
  INSERT_SALE_SQL,
  MARK_PAID_SQL,
  SELECT_SALE_SQL,
  newSaleId,
  rowToSale,
  type StoredSale,
} from "./sale-record";
import { tokenBySymbol } from "./tokens";

const DAY_MS = 24 * 60 * 60 * 1000;

/** Drop unpaid sales whose rate lock ended more than a day ago. */
export async function pruneExpiredUnpaid(): Promise<void> {
  try {
    await sql(`delete from sales where status = 'open' and expires_at < $1`, [Date.now() - DAY_MS]);
  } catch (error) {
    console.error("sale prune failed", error instanceof Error ? error.name : "error");
  }
}

export async function createStoredSale(
  input: {
    vendorWallet: string;
    token: string;
    ngnAmount: number;
    streetBufferPct?: number;
  },
  request?: Request,
): Promise<StoredSale> {
  await pruneExpiredUnpaid();
  const wallet = parseAddress(input.vendorWallet.trim());
  const token = tokenBySymbol(input.token.trim().toUpperCase());
  const ngn = Number(input.ngnAmount);
  const buffer = Number.isFinite(input.streetBufferPct) ? Number(input.streetBufferPct) : 3.5;
  if (!wallet || !token) throw new Error("Send a Solana address and an accepted token.");
  if (!Number.isFinite(ngn) || ngn <= 0 || ngn > 1_000_000_000) throw new Error("Enter a naira amount.");
  if (buffer < 0 || buffer > 20) throw new Error("Buffer must be between 0 and 20.");
  const prices = await getPrices(request);
  const quote = prices?.prices[token.symbol];
  if (!prices || prices.stale || !quote?.ngn || !quote.available) {
    throw new Error("Couldn't refresh the CoinGecko rate. Try again.");
  }
  const raw = ngnToTokenRaw(ngn, quote.ngn, buffer, token.decimals);
  const tokenAmount = formatRaw(raw, token.decimals);
  const streetRate = streetNgnPerToken(quote.ngn, buffer);
  const startedAt = Date.now();
  const sale: StoredSale = {
    id: newSaleId(),
    vendorWallet: wallet.toBase58(),
    token: token.symbol,
    mint: token.mint,
    ngnAmount: ngn,
    tokenAmount,
    streetRate,
    bufferPct: buffer,
    reference: Keypair.generate().publicKey.toBase58(),
    startedAt,
    expiresAt: startedAt + 10 * 60 * 1000,
    status: "open",
    paidSignature: null,
    paidAt: null,
  };
  await sql(INSERT_SALE_SQL, [
    sale.id,
    "",
    sale.vendorWallet,
    sale.token,
    sale.mint,
    String(sale.ngnAmount),
    sale.tokenAmount,
    formatRateParam(sale.streetRate),
    sale.bufferPct,
    sale.reference,
    sale.startedAt,
    sale.expiresAt,
  ]);
  return sale;
}

export async function getStoredSale(id: string): Promise<StoredSale | null> {
  if (!/^[A-Za-z0-9_-]{16}$/.test(id)) return null;
  const rows = await sql<Record<string, unknown>>(SELECT_SALE_SQL, [id]);
  return rows[0] ? rowToSale(rows[0]) : null;
}

export async function markSalePaid(id: string, signature: string, paidAt: number): Promise<void> {
  await sql(MARK_PAID_SQL, [id, signature, paidAt]);
}

export function publicSale(sale: StoredSale) {
  return {
    id: sale.id,
    shortPath: `/p/${sale.id}`,
    vendorWallet: sale.vendorWallet,
    token: sale.token,
    mint: sale.mint,
    ngnAmount: sale.ngnAmount,
    tokenAmount: sale.tokenAmount,
    streetRate: sale.streetRate,
    reference: sale.reference,
    startedAt: sale.startedAt,
    expiresAt: sale.expiresAt,
    status: sale.status,
    paidSignature: sale.paidSignature,
  };
}
