import assert from "node:assert/strict";
import { test } from "node:test";
import { decimalToRaw, formatRaw, ngnToTokenRaw, streetNgnPerToken } from "./money";

test("exact USDC with no buffer is 1 token", () => {
  assert.equal(ngnToTokenRaw(1368.25, 1368.25, 0, 6), 1_000_000n);
});

test("3.5 percent buffer rounds up in the seller's favor", () => {
  assert.equal(ngnToTokenRaw(1368.25, 1368.25, 3.5, 6), 1_035_000n);
  assert.equal(formatRaw(1_035_000n, 6), "1.035");
});

test("fractional naira prices ceil instead of shorting the seller", () => {
  assert.equal(ngnToTokenRaw(10, 3, 0, 2), 334n);
  assert.equal(formatRaw(334n, 2), "3.34");
});

test("decimal strings become raw token units", () => {
  assert.equal(decimalToRaw("1.035", 6), 1_035_000n);
  assert.equal(decimalToRaw("1", 6), 1_000_000n);
  assert.equal(decimalToRaw("0.000001", 6), 1n);
  assert.equal(decimalToRaw("1.0350001", 6), null);
  assert.equal(decimalToRaw("-1", 6), null);
});

test("street rate is the CoinGecko rate after the buffer", () => {
  const street = streetNgnPerToken(1368.25, 3.5);
  assert.ok(Math.abs(street - 1368.25 / 1.035) < 1e-9);
});
