import assert from "node:assert/strict";
import { test } from "node:test";
import { createTtlCache } from "./cache";

test("fresh cache is shared and expired data stays available", () => {
  const cache = createTtlCache<{ updatedAt: string }>(4);
  cache.set("prices", { updatedAt: "2026-12-12T00:00:00.000Z" }, 60_000, 1_000);
  assert.deepEqual(cache.getFresh("prices", 1_000 + 59_000), { updatedAt: "2026-12-12T00:00:00.000Z" });
  assert.equal(cache.getFresh("prices", 1_000 + 60_000), null);
  assert.equal(cache.getAny("prices")?.storedAt, 1_000);
  assert.equal(cache.getAny("prices")?.value.updatedAt, "2026-12-12T00:00:00.000Z");
});
