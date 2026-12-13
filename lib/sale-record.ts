import { randomBytes } from "node:crypto";
import { formatNgn } from "./money";

export function newSaleId(): string {
  return randomBytes(12).toString("base64url");
}

export type StoredSale = {
  id: string;
  vendorWallet: string;
  token: string;
  mint: string;
  ngnAmount: number;
  tokenAmount: string;
  streetRate: number;
  bufferPct: number;
  reference: string;
  startedAt: number;
  expiresAt: number;
  status: "open" | "paid";
  paidSignature: string | null;
  paidAt: number | null;
};

export type BuyerPhase = "missing" | "expired" | "paid" | "open";

export function buyerPhase(sale: Pick<StoredSale, "status" | "expiresAt"> | null, now: number): BuyerPhase {
  if (!sale) return "missing";
  if (sale.status === "paid") return "paid";
  if (now > sale.expiresAt) return "expired";
  return "open";
}

export function paymentPreview(input: {
  phase: BuyerPhase;
  ngnAmount?: number;
}): { title: string; description: string } {
  const description = "1-tap Solana payment via Release or Hold";
  if (input.phase !== "open" || input.ngnAmount == null) {
    return { title: "Payment Link · Release or Hold", description };
  }
  return { title: `Pay ${formatNgn(input.ngnAmount)} · Release or Hold`, description };
}

export const OLD_PAY_MESSAGE =
  "Old payment links are no longer supported. Ask the seller for a new short payment link.";

export const INSERT_SALE_SQL = `insert into sales (
  id, vendor_name, vendor_wallet, token, mint, ngn_amount, token_amount, street_rate, buffer_pct,
  reference_key, started_at, expires_at, status, paid_signature, paid_at
) values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,'open',null,null)`;

export const SELECT_SALE_SQL = `select * from sales where id = $1`;

export const MARK_PAID_SQL = `update sales set status = 'paid', paid_signature = $2, paid_at = $3
where id = $1 and status = 'open'`;

export function rowToSale(row: Record<string, unknown>): StoredSale {
  return {
    id: String(row.id),
    vendorWallet: String(row.vendor_wallet),
    token: String(row.token),
    mint: String(row.mint),
    ngnAmount: Number(row.ngn_amount),
    tokenAmount: String(row.token_amount),
    streetRate: Number(row.street_rate),
    bufferPct: Number(row.buffer_pct),
    reference: String(row.reference_key),
    startedAt: Number(row.started_at),
    expiresAt: Number(row.expires_at),
    status: row.status === "paid" ? "paid" : "open",
    paidSignature: row.paid_signature == null ? null : String(row.paid_signature),
    paidAt: row.paid_at == null ? null : Number(row.paid_at),
  };
}
