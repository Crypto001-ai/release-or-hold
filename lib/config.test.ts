import assert from "node:assert/strict";
import { test } from "node:test";
import {
  coingeckoEndpoint,
  coingeckoRequestHeaders,
  describeConfig,
  MissingSecretsError,
  publicReadiness,
} from "./config";

const helius = "https://mainnet.helius-rpc.com/?api-key=super-secret-value";
const pro = "https://pro-api.coingecko.com/api/v3";

test("missing secrets are named and nothing else is invented", () => {
  const status = describeConfig({});
  assert.deepEqual(status.missing, ["COINGECKO_API_KEY", "COINGECKO_API_BASE_URL", "SOLANA_RPC_URL"]);
  assert.equal(status.coingeckoApiKey, false);
  assert.equal(status.coingeckoApiBaseUrl, false);
  assert.equal(status.solanaRpcUrl, false);
  assert.equal(status.coingeckoHost, null);
  assert.equal(status.solanaRpcHost, null);
  assert.equal(new MissingSecretsError(status.missing).message, "Missing COINGECKO_API_KEY, COINGECKO_API_BASE_URL, SOLANA_RPC_URL.");
});

test("configured status keeps only hostnames", () => {
  const status = describeConfig({
    COINGECKO_API_KEY: "cg-live-key",
    COINGECKO_API_BASE_URL: `${pro}/`,
    SOLANA_RPC_URL: helius,
  });
  assert.deepEqual(status.missing, []);
  assert.equal(status.coingeckoApiKey, true);
  assert.equal(status.coingeckoHost, "pro-api.coingecko.com");
  assert.equal(status.solanaRpcHost, "mainnet.helius-rpc.com");
  const encoded = JSON.stringify(status);
  assert.equal(encoded.includes("super-secret-value"), false);
  assert.equal(encoded.includes("cg-live-key"), false);
  assert.equal(encoded.includes("api-key"), false);
  assert.equal(encoded.includes("?"), false);
});

test("the public status is only ok or not, with no secret names", () => {
  const ready = publicReadiness({
    COINGECKO_API_KEY: "cg-live-key",
    COINGECKO_API_BASE_URL: pro,
    SOLANA_RPC_URL: helius,
  });
  assert.deepEqual(ready, { ok: true });
  const encoded = JSON.stringify(ready);
  assert.equal(encoded.includes("COINGECKO"), false);
  assert.equal(encoded.includes("SOLANA"), false);
  assert.equal(encoded.includes("missing"), false);
  assert.equal(encoded.includes("super-secret-value"), false);
  assert.equal(encoded.includes("helius"), false);
  assert.equal(encoded.includes("coingecko"), false);
  const down = JSON.stringify(publicReadiness({}));
  assert.equal(down, JSON.stringify({ ok: false }));
  assert.equal(down.includes("COINGECKO"), false);
  assert.equal(down.includes("SOLANA"), false);
});

test("CoinGecko requests use the Pro base URL and pro header", () => {
  const headers = coingeckoRequestHeaders("cg-live-key");
  assert.equal(headers["x-cg-pro-api-key"], "cg-live-key");
  assert.equal("x-cg-demo-api-key" in headers, false);
  assert.equal(
    coingeckoEndpoint(pro, "/onchain/networks/solana/tokens/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v"),
    "https://pro-api.coingecko.com/api/v3/onchain/networks/solana/tokens/EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
  );
  assert.equal(coingeckoEndpoint(pro, "/onchain/networks/solana/tokens/mint/info").includes("api-key"), false);
});
