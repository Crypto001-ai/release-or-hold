import assert from "node:assert/strict";
import { test } from "node:test";
import { isInAppBrowser, phantomLink, solflareLink } from "./links";

test("phantom and solflare links are precomputed universal links", () => {
  const current = "https://pay.example/pay?to=abc&ngn=10";
  const origin = "https://pay.example";
  assert.equal(
    phantomLink(current, origin),
    `https://phantom.com/ul/browse/${encodeURIComponent(current)}?ref=${encodeURIComponent(origin)}`,
  );
  assert.equal(
    solflareLink(current, origin),
    `https://solflare.com/ul/v1/browse/${encodeURIComponent(current)}?ref=${encodeURIComponent(origin)}`,
  );
});

test("chat app webviews are detected", () => {
  assert.equal(isInAppBrowser("Mozilla/5.0 WhatsApp/2.23.20"), true);
  assert.equal(isInAppBrowser("Mozilla/5.0 Telegram-Android"), true);
  assert.equal(isInAppBrowser("Mozilla/5.0 Chrome/120.0.0.0"), false);
});
