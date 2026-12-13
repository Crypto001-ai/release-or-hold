# Release or Hold

Nigerian vendors accept Solana stablecoins and tokens, and only release goods when payment is verified: **RELEASE** or **HOLD**.

A vendor types a naira amount, shares a short pay link in WhatsApp or Telegram, and watches one card. The buyer pays in Phantom or Solflare. There is no login and no QR code on the buyer’s phone. While Solana is still confirming, the card stays on **WAIT**.

Built for the CoinGecko API × Superteam Long Tail Hackathon. Prices on screen are marked **Powered by CoinGecko**.

## Features

- **Rates** shows the buffered CoinGecko naira price for the tokens a vendor can accept: USDC, USDT, SOL, JUP, and BONK. The default street buffer is 3.5%.
- **Calculator** turns a naira amount into the token amount at that street rate.
- **Tamper-proof `/p/{id}` pay links.** The amount, token, recipient, Solana Pay reference, and expiry are stored on the server. Old query-string pay links no longer start a payment. WhatsApp and Telegram previews show only the naira amount, not a shop name.
- **Verdict on the sale screen.** **RELEASE** only after a finalized mainnet payment matches the sale. Otherwise the vendor sees **WAIT** or **HOLD**.
- **Phantom and Solflare mobile deep links** (`phantom.com/ul/browse` and `solflare.com/ul/v1/browse`), plus connect-and-pay inside those wallet browsers.
- The buyer sees the **full recipient wallet**, with a prompt to check it against the seller. Pay links do not accept or display a shop name.

## How CoinGecko API is used

Server routes call the **CoinGecko Pro API**. The base URL is `COINGECKO_API_BASE_URL` (for example `https://pro-api.coingecko.com/api/v3`) and every request sends `x-cg-pro-api-key`. There is no public-API fallback.

Endpoints used in code:

- `GET /simple/price?ids=usd-coin,tether,solana,jupiter-exchange-solana,bonk&vs_currencies=ngn,usd&include_last_updated_at=true` for naira and dollar prices.
- `GET /onchain/networks/solana/tokens/{mint}` for identity and pool reserves.
- `GET /onchain/networks/solana/tokens/{mint}/info` for the CoinGecko coin id, GT score, honeypot flag, and mint or freeze authority.
- `GET /onchain/networks/solana/tokens/{mint}/pools?page=1` for the top pools by USD reserve.

Paid lookups run only for the five accepted mints. Prices are cached for **60 seconds** and token checks for **5 minutes**. Each cache key has a **single in-flight request**, so overlapping callers share one upstream call. If a price refresh fails or is over the shared budget, the last saved price book can be shown as stale. A release still requires a fresh token check: if CoinGecko cannot be reached and the saved check has expired, the verdict is **HOLD**.

A release also requires the official coin id, a honeypot flag that is not true, a GT score that is missing or at least 15, and at least $25,000 of pool liquidity.

## How Solana is used

- Each sale gets a Solana Pay **reference** (a random public key). The buyer’s transfer includes that reference as a read-only account. A matching amount without that reference does not release.
- The server reads signatures and confirmation through `SOLANA_RPC_URL`, an https mainnet RPC such as **Helius**. There is no public RPC fallback.
- **RELEASE** requires Solana `finalized` status. `processed` or `confirmed` stays on **WAIT**.
- The CoinGecko rate is **locked for 10 minutes** when the pay link is created. If the lock ends before the payment is finalized, the verdict is **HOLD** and the vendor creates a new link.
- The buyer page asks the server for a blockhash, the token accounts in that sale, and relay of one signed transfer for the open sale. It does not use the RPC as an open proxy.

## Security

- `COINGECKO_API_KEY`, `COINGECKO_API_BASE_URL`, `SOLANA_RPC_URL`, and `DATABASE_URL` are server-only. `.env.example` keeps them blank. The key is never sent to the browser.
- `GET /api/config-status` returns only `{ "ok": true }` or `{ "ok": false }`. It does not return secret names, hosts, or values.
- Pay-link fields live in Postgres (embedded Postgres locally). Buyers cannot edit the amount or recipient in the URL.
- CoinGecko onchain checks are limited to the USDC, USDT, SOL, JUP, and BONK mints.
- Each visitor (the last forwarding-hop IP, stored as a hash) and the whole app share a one-minute budget. Verdict polling also has a per-sale cap. If the counter cannot be saved, the call is refused.
- Creating a sale and relaying a transaction must come from this app (same-origin `Origin` or `Referer`, and `Sec-Fetch-Site: same-origin` when that header is present).

## Local setup

```bash
npm install
cp .env.example .env.local
npm run dev
```

Fill `COINGECKO_API_KEY`, `COINGECKO_API_BASE_URL`, and `SOLANA_RPC_URL` in `.env.local`. Leave `DATABASE_URL` blank to use the embedded database. Set `DATABASE_URL` to a Postgres URL for a published app. `npm run build` applies SQL migrations only when `DATABASE_URL` is set.

```bash
npm test
npm run build
npm run smoke
```

## Tech stack

Next.js 15 (App Router), React 18, TypeScript, and Tailwind CSS. Solana via `@solana/web3.js`, `@solana/spl-token`, and the Phantom, Solflare, and Solana Mobile wallet adapters. CoinGecko Pro on the server. Postgres through `pg`, with PGlite when `DATABASE_URL` is unset. Tests run with `tsx` and the Node test runner.

## Screenshots

1. **Sale desk** — `[screenshot placeholder]` Naira amount, accepted token, and the full recipient wallet.
2. **Rates** — `[screenshot placeholder]` Buffered CoinGecko prices for USDC, USDT, SOL, JUP, and BONK.
3. **Calculator** — `[screenshot placeholder]` Naira in, token amount out.
4. **Pay link** — `[screenshot placeholder]` A `/p/` link and the WhatsApp or Telegram preview, showing only the naira amount.
5. **Buyer pay** — `[screenshot placeholder]` Phantom and Solflare deep links, then the payment in the wallet.
6. **Verdict** — `[screenshot placeholder]` RELEASE, WAIT, or HOLD on the vendor’s screen.
