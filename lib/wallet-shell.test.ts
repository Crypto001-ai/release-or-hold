import assert from "node:assert/strict";
import { test } from "node:test";
import { detectWalletShell } from "./wallet-shell";

const desktopChrome =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const androidChrome =
  "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";
const iphoneSafari =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1";

test("desktop Chrome with wallet extensions stays an external browser", () => {
  assert.equal(
    detectWalletShell({ userAgent: desktopChrome, phantomInjected: true, solflareInjected: true }),
    null,
  );
  assert.equal(
    detectWalletShell({ userAgent: `${desktopChrome} Phantom`, phantomInjected: true, solflareInjected: false }),
    null,
  );
});

test("external mobile Chrome and Safari keep the open-in-wallet options", () => {
  assert.equal(detectWalletShell({ userAgent: androidChrome, phantomInjected: false, solflareInjected: false }), null);
  assert.equal(detectWalletShell({ userAgent: iphoneSafari, phantomInjected: false, solflareInjected: false }), null);
  assert.equal(
    detectWalletShell({
      userAgent: `${androidChrome} WhatsApp/2.23.20`,
      phantomInjected: false,
      solflareInjected: false,
    }),
    null,
  );
});

test("Phantom and Solflare mobile browsers are recognized from the UA or the injected provider", () => {
  assert.equal(
    detectWalletShell({ userAgent: `${androidChrome} Phantom/24.1.0`, phantomInjected: false, solflareInjected: false }),
    "phantom",
  );
  assert.equal(
    detectWalletShell({ userAgent: androidChrome, phantomInjected: true, solflareInjected: false }),
    "phantom",
  );
  assert.equal(
    detectWalletShell({ userAgent: `${iphoneSafari} Solflare`, phantomInjected: false, solflareInjected: false }),
    "solflare",
  );
  assert.equal(
    detectWalletShell({ userAgent: iphoneSafari, phantomInjected: false, solflareInjected: true }),
    "solflare",
  );
});

test("an ambiguous mobile injection does not hide the wallet links", () => {
  assert.equal(
    detectWalletShell({ userAgent: androidChrome, phantomInjected: true, solflareInjected: true }),
    null,
  );
});
