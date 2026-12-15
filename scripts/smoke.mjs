const base = process.env.BASE_URL || "http://127.0.0.1:3456";
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

const sameOrigin = { origin: base, "sec-fetch-site": "same-origin" };

async function get(path, headers = {}) {
  const response = await fetch(`${base}${path}`, { headers });
  const text = await response.text();
  return { response, text, json: () => JSON.parse(text) };
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const home = await get("/");
assert(home.response.status === 200, "home status");
assert(home.text.includes("Release or Hold"), "home missing title");
assert(home.text.includes("Generate 1-Tap Pay Link"), "home missing sale action");

const config = await get("/api/config-status");
const configBody = config.json();
assert(config.response.status === 200, `config status ${config.response.status}`);
assert(typeof configBody.ok === "boolean", "config status is not a boolean");
assert(!config.text.includes("COINGECKO"), "config status named a secret");
assert(!config.text.includes("SOLANA"), "config status named a secret");
assert(!config.text.includes("missing"), "config status listed secrets");
assert(!config.text.includes("api-key"), "config status leaked an api key");
assert(!config.text.includes("mainnet-beta.solana.com"), "config status used the public rpc");
assert(!config.text.includes("geckoterminal"), "config status used geckoterminal");

const prices = await get("/api/coingecko/prices", sameOrigin);
const priceBody = prices.json();
if (!configBody.ok) {
  assert(prices.response.status === 503, `prices should fail closed, got ${prices.response.status}`);
  assert(!prices.text.includes("COINGECKO_API_KEY"), "prices named a secret");
  assert(!prices.text.includes("geckoterminal"), "prices fell back to geckoterminal");
} else {
  assert(prices.response.status === 200, `prices status ${prices.response.status} ${prices.text.slice(0, 200)}`);
  assert(priceBody.prices.USDC.ngn > 100, "USDC naira price missing");
  assert(priceBody.attribution === "Powered by CoinGecko", "prices attribution missing");
}

const token = await get(`/api/coingecko/token-check?mint=${usdc}`, sameOrigin);
const tokenBody = token.json();
if (!configBody.ok) {
  assert(token.response.status === 503, `token-check status ${token.response.status}`);
  assert(tokenBody.failSafe === "HOLD", "missing key was not a fail-safe hold");
  assert(!token.text.includes("COINGECKO_API_KEY"), "token-check named a secret");
} else {
  assert(token.response.status === 200, `token-check status ${token.response.status}`);
  assert(tokenBody.identity.coingeckoCoinId === "usd-coin", `USDC coin id ${tokenBody.identity?.coingeckoCoinId}`);
  assert(tokenBody.ok === true, "official USDC did not pass");
}

const { Keypair } = await import("@solana/web3.js");
const reference = Keypair.generate().publicKey.toBase58();
const vendor = Keypair.generate().publicKey.toBase58();
const verdictResponse = await fetch(`${base}/api/verdict`, {
  method: "POST",
  headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: base },
  body: JSON.stringify({
    reference,
    vendorWallet: vendor,
    expectedMint: usdc,
    expectedAmount: "1",
    expectedNgn: 1500,
    saleId: "not-a-real-sale-id",
  }),
});
const verdict = await verdictResponse.json();
assert(verdictResponse.status === 404, `unknown sale status ${verdictResponse.status} ${JSON.stringify(verdict).slice(0, 240)}`);
assert(verdict.verdict !== "RELEASE", "unknown sale released goods");

const inspectResponse = await fetch(`${base}/api/inspect`, {
  method: "POST",
  headers: { "content-type": "application/json", "sec-fetch-site": "same-origin", origin: base },
  body: JSON.stringify({ query: usdc }),
});
const inspected = await inspectResponse.json();
assert(inspected.releaseGoods === false, "inspect released goods");
if (configBody.ok) {
  assert(inspectResponse.status === 200, "inspect failed");
  assert(inspected.token?.coingeckoCoinId === "usd-coin", "inspect missed USDC");
} else {
  assert(inspectResponse.status === 503, `inspect status ${inspectResponse.status}`);
  assert(inspected.verdict === "HOLD", "unconfigured inspect did not hold");
}

const pay = await get(
  `/pay?to=${vendor}&ngn=1600&token=USDC&amt=1.17&mint=${usdc}&ref=${reference}&rate=1368.25&exp=${Date.now() + 600000}&label=Ada`,
);
assert(pay.response.status === 200, `pay status ${pay.response.status}`);
assert(pay.text.includes("no longer supported"), "old pay links still work");
assert(!pay.text.includes("Open in Phantom"), "old pay page still offers a wallet");
assert(!pay.text.includes("COINGECKO_API_KEY"), "pay page leaked the key name");
assert(!pay.text.includes("mainnet-beta.solana.com"), "pay page used the public rpc");
assert(!pay.text.includes("api-key"), "pay page leaked an api key");

console.log("smoke ok", {
  ok: configBody.ok,
  verdict: verdict.verdict,
});
