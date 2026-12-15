import assert from "node:assert/strict";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { RECIPIENT_NOTE } from "./copy";
import {
  INSERT_SALE_SQL,
  MARK_PAID_SQL,
  OLD_PAY_MESSAGE,
  SELECT_SALE_SQL,
  buyerPhase,
  newSaleId,
  paymentPreview,
  rowToSale,
} from "./sale-record";

test("sale ids are random and unguessable", () => {
  const ids = new Set(Array.from({ length: 20 }, () => newSaleId()));
  assert.equal(ids.size, 20);
  for (const id of ids) {
    assert.match(id, /^[A-Za-z0-9_-]{16}$/);
    assert.equal(/^\d+$/.test(id), false);
  }
});

test("buyer phases and previews hide the wallet", () => {
  const wallet = "Ajzm1111111111111111111111111111111111rDuQ";
  assert.equal(buyerPhase(null, 10), "missing");
  assert.equal(buyerPhase({ status: "open", expiresAt: 5 }, 10), "expired");
  assert.equal(buyerPhase({ status: "paid", expiresAt: 5 }, 10), "paid");
  assert.equal(buyerPhase({ status: "open", expiresAt: 20 }, 10), "open");
  const open = paymentPreview({ phase: "open", ngnAmount: 5000 });
  assert.equal(open.title, "Pay ₦5,000.00 · Release or Hold");
  assert.equal(open.description, "1-tap Solana payment via Release or Hold");
  assert.equal(open.title.includes("TechAbdullahi"), false);
  assert.equal(open.title.includes(wallet), false);
  assert.equal(open.description.includes(wallet), false);
  assert.equal(RECIPIENT_NOTE, "Verify this recipient address with the seller before paying.");
  assert.equal(/verified seller/i.test(RECIPIENT_NOTE), false);
  assert.equal(paymentPreview({ phase: "expired" }).title, "Payment Link · Release or Hold");
  assert.match(OLD_PAY_MESSAGE, /no longer supported/i);
});

test("a sale can be saved, loaded, and marked paid", async () => {
  const db = new PGlite();
  await db.exec(`create table sales (
    id text primary key,
    vendor_name text not null,
    vendor_wallet text not null,
    token text not null,
    mint text not null,
    ngn_amount text not null,
    token_amount text not null,
    street_rate text not null,
    buffer_pct double precision not null,
    reference_key text not null,
    started_at bigint not null,
    expires_at bigint not null,
    status text not null,
    paid_signature text,
    paid_at bigint
  )`);
  const id = newSaleId();
  await db.query(INSERT_SALE_SQL, [
    id,
    "TechAbdullahi Store",
    "Ajzm1111111111111111111111111111111111rDuQ",
    "USDC",
    "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    "5000",
    "3.72",
    "1344",
    3.5,
    "Ref111111111111111111111111111111111111111",
    1_000,
    1_000 + 600_000,
  ]);
  const loaded = rowToSale((await db.query(SELECT_SALE_SQL, [id])).rows[0] as Record<string, unknown>);
  assert.equal(loaded.status, "open");
  assert.equal("vendorName" in loaded, false);
  assert.equal(JSON.stringify(loaded).includes("TechAbdullahi"), false);
  assert.equal(loaded.vendorWallet, "Ajzm1111111111111111111111111111111111rDuQ");
  await db.query(MARK_PAID_SQL, [id, "sig123", 2_000]);
  const paid = rowToSale((await db.query(SELECT_SALE_SQL, [id])).rows[0] as Record<string, unknown>);
  assert.equal(paid.status, "paid");
  assert.equal(paid.paidSignature, "sig123");
  assert.equal(buyerPhase(paid, 9_999), "paid");
  await db.close();
});
