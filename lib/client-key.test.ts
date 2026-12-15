import assert from "node:assert/strict";
import { test } from "node:test";
import { clientIdentity, pollBuckets, rateBuckets } from "./client-key";
import { isAcceptedMint, TOKENS } from "./tokens";

function headers(values: Record<string, string>): { get(name: string): string | null } {
  return { get: (name) => values[name.toLowerCase()] ?? null };
}

test("a forged forwarding prefix does not create a new client", () => {
  const real = clientIdentity(headers({ "x-forwarded-for": "203.0.113.8" }));
  const forged = clientIdentity(headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.8" }));
  assert.equal(real, forged);
  assert.notEqual(real, clientIdentity(headers({ "x-forwarded-for": "198.51.100.4" })));
});

test("each visitor has a separate rate bucket and one shared ceiling", () => {
  const first = rateBuckets("solana-send", clientIdentity(headers({ "x-forwarded-for": "203.0.113.8" })));
  const second = rateBuckets("solana-send", clientIdentity(headers({ "x-real-ip": "198.51.100.4" })));
  assert.notEqual(first.visitor, second.visitor);
  assert.equal(first.all, "solana-send:all");
  assert.equal(second.all, first.all);
  assert.equal(
    rateBuckets("solana-send", clientIdentity(headers({ "x-forwarded-for": "1.1.1.1, 203.0.113.8" }))).visitor,
    first.visitor,
  );
});

test("only USDC, USDT, SOL, JUP, and BONK can open a CoinGecko lookup", () => {
  for (const token of Object.values(TOKENS)) assert.equal(isAcceptedMint(token.mint), true);
  assert.equal(isAcceptedMint("FakeMint11111111111111111111111111111111111"), false);
  assert.equal(isAcceptedMint(""), false);
});

test("each sale has its own verdict cap under the shared ceiling", () => {
  const visitor = clientIdentity(headers({ "x-forwarded-for": "203.0.113.8" }));
  const first = pollBuckets("verdict", visitor, "abcdefghijklmnop");
  const second = pollBuckets("verdict", visitor, "qrstuvwxyz012345");
  const other = pollBuckets("verdict", clientIdentity(headers({ "x-real-ip": "198.51.100.4" })), "abcdefghijklmnop");
  assert.notEqual(first.sale, second.sale);
  assert.equal(first.visitor, second.visitor);
  assert.notEqual(first.visitor, other.visitor);
  assert.equal(other.sale, first.sale);
  assert.equal(first.all, "verdict:all");
  assert.equal(second.all, first.all);
});
