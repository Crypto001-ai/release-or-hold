import { Transaction } from "@solana/web3.js";
import { takeClientBudget } from "@/lib/budget";
import { getConnection } from "@/lib/chain";
import { isConfigurationError } from "@/lib/config";
import { json, readBody, tooLarge } from "@/lib/http";
import { saleCanRelay, transactionPaysSale } from "@/lib/sale-payment";
import { getStoredSale, pruneExpiredUnpaid } from "@/lib/sales";
import { allowsSameOriginWrite } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  if (tooLarge(request)) return json({ error: "Request is too large." }, 413);
  const body = await readBody(request);
  const saleId = typeof body?.saleId === "string" ? body.saleId.trim() : "";
  const encoded = typeof body?.transaction === "string" ? body.transaction.trim() : "";
  if (!saleId || !encoded || encoded.length > 2_000 || !/^[A-Za-z0-9+/=]+$/.test(encoded)) {
    return json({ error: "Send the sale and one signed transaction." }, 400);
  }
  let raw: Buffer;
  try {
    raw = Buffer.from(encoded, "base64");
    if (raw.length === 0 || raw.length > 1_232) throw new Error("size");
    Transaction.from(raw);
  } catch {
    return json({ error: "That transaction could not be read." }, 400);
  }

  await pruneExpiredUnpaid();
  const sale = await getStoredSale(saleId);
  if (!sale) return json({ error: "This payment link was not found." }, 403);
  if (!saleCanRelay(sale, Date.now())) {
    return json({ error: "This payment link is not open." }, 403);
  }
  if (!transactionPaysSale(raw, sale)) {
    return json({ error: "That transaction does not match this sale." }, 400);
  }
  if (!(await takeClientBudget(request, "solana-send", 4, 40))) {
    return json({ error: "Too many payment attempts. Wait a moment." }, 429);
  }
  try {
    const signature = await getConnection().sendRawTransaction(raw, {
      skipPreflight: false,
      preflightCommitment: "confirmed",
      maxRetries: 3,
    });
    return json({ signature });
  } catch (error) {
    if (isConfigurationError(error)) return json({ error: "The payment did not reach Solana." }, 503);
    console.error("send failed", error instanceof Error ? error.name : "error");
    return json({ error: "The payment did not reach Solana." }, 502);
  }
}
