const base = process.env.BASE_URL || "http://127.0.0.1:3456";
const usdc = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";

async function get(path) {
  const response = await fetch(`${base}${path}`);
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

const prices = await get("/api/coingecko/prices");
const priceBody = prices.json();
assert(prices.response.status === 200, `prices status ${prices.response.status} ${prices.text.slice(0, 200)}`);
assert(priceBody.prices.USDC.ngn > 100, "USDC naira price missing");
assert(priceBody.prices.SOL.usd > 0, "SOL usd price missing");
assert(priceBody.attribution === "Powered by CoinGecko", "prices attribution missing");
assert(priceBody.updatedAt, "prices updatedAt missing");

const token = await get(`/api/coingecko/token-check?mint=${usdc}`);
const tokenBody = token.json();
assert(token.response.status === 200, `token-check status ${token.response.status}`);
assert(tokenBody.identity.coingeckoCoinId === "usd-coin", `USDC coin id ${tokenBody.identity?.coingeckoCoinId}`);
assert(tokenBody.security.honeypot !== true, "USDC marked honeypot");
assert(tokenBody.security.gtScore > 15, "USDC gt score missing");
assert(tokenBody.liquidity.reserveUsd > 25000, "USDC liquidity missing");
assert(tokenBody.ok === true, "official USDC did not pass");
assert(tokenBody.attribution === "Powered by CoinGecko", "token attribution missing");

const bogus = await get("/api/coingecko/token-check?mint=11111111111111111111111111111111");
const bogusBody = bogus.json();
assert(bogus.response.status === 200, `bogus status ${bogus.response.status}`);
assert(bogusBody.ok === false && bogusBody.failSafe === "HOLD", "unknown address was not a fail-safe hold");

const { Keypair } = await import("@solana/web3.js");
const reference = Keypair.generate().publicKey.toBase58();
const vendor = Keypair.generate().publicKey.toBase58();
const verdictResponse = await fetch(`${base}/api/verdict`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    reference,
    vendorWallet: vendor,
    expectedMint: usdc,
    expectedAmount: "1",
    expectedNgn: 1500,
    startedAt: Date.now(),
  }),
});
const verdict = await verdictResponse.json();
assert(verdictResponse.status === 200, `verdict status ${verdictResponse.status}`);
assert(verdict.verdict === "WAIT", `empty sale was ${verdict.verdict}: ${verdict.reason}`);
assert(verdict.releaseGoods === false, "empty sale released goods");

const inspectResponse = await fetch(`${base}/api/inspect`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ query: usdc }),
});
const inspected = await inspectResponse.json();
assert(inspectResponse.status === 200, "inspect failed");
assert(inspected.releaseGoods === false, "inspect released goods");
assert(inspected.token?.coingeckoCoinId === "usd-coin", "inspect missed USDC");

const pay = await get(
  `/pay?to=${vendor}&ngn=1600&token=USDC&amt=1.17&mint=${usdc}&ref=${reference}&rate=1368.25&exp=${Date.now() + 600000}&label=Ada`,
);
assert(pay.response.status === 200, `pay status ${pay.response.status}`);
assert(pay.text.includes("1.17"), "pay page missing token amount");
assert(pay.text.includes("Open in Phantom"), "pay page missing Phantom link");
assert(pay.text.includes("Open in Solflare"), "pay page missing Solflare link");
assert(pay.text.includes("Powered by CoinGecko"), "pay page missing attribution");
assert(!pay.text.includes("COINGECKO_API_KEY"), "pay page leaked the key name");

console.log("smoke ok", {
  usdcNgn: priceBody.prices.USDC.ngn,
  gtScore: tokenBody.security.gtScore,
  verdict: verdict.verdict,
});
