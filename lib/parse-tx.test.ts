import assert from "node:assert/strict";
import { test } from "node:test";
import { incomingFromParsed } from "./parse-tx";

test("incoming SPL and SOL deltas belong to the vendor", () => {
  const incoming = incomingFromParsed(
    {
      meta: {
        err: null,
        preBalances: [1_000, 500],
        postBalances: [900, 2_500],
        preTokenBalances: [
          {
            accountIndex: 2,
            mint: "MintA",
            owner: "Vendor",
            uiTokenAmount: { amount: "1000", decimals: 6 },
          },
        ],
        postTokenBalances: [
          {
            accountIndex: 2,
            mint: "MintA",
            owner: "Vendor",
            uiTokenAmount: { amount: "2500", decimals: 6 },
          },
          {
            accountIndex: 3,
            mint: "MintB",
            owner: "SomeoneElse",
            uiTokenAmount: { amount: "9000", decimals: 6 },
          },
        ],
      },
      accountKeys: ["Payer", { pubkey: "Vendor" }],
    },
    "Vendor",
  );

  assert.ok(incoming);
  assert.equal(incoming?.nativeLamports, 2_000n);
  assert.deepEqual(incoming?.tokens, [{ mint: "MintA", raw: 1_500n, decimals: 6 }]);
});

test("failed transactions are ignored", () => {
  assert.equal(
    incomingFromParsed(
      {
        meta: { err: { InstructionError: [0, "Custom"] }, preBalances: [1], postBalances: [2] },
        accountKeys: ["Vendor"],
      },
      "Vendor",
    ),
    null,
  );
});
