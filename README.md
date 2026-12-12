# Release or Hold

Mobile-first Solana checkout for the CoinGecko API × Superteam Long Tail Hackathon.

A vendor types a naira amount, sends a 1-tap pay link in WhatsApp or Telegram, and watches one screen: **release**, **wait**, or **hold**. Buyers open that link in Phantom or Solflare. There is no login and no QR code on the buyer’s phone.

## Run

```bash
npm install
npm run dev
```

Copy `.env.example` to `.env.local` only if you have a CoinGecko demo/pro key or a private Solana RPC. Both are optional. Prices use CoinGecko’s public API. Onchain token checks use CoinGecko when `COINGECKO_API_KEY` is set, and CoinGecko’s public GeckoTerminal onchain API when it is not. The Solana network id is `solana`.

The key is read only inside server routes. It is never sent to the browser.

## What a green card means

`RELEASE` is returned only when a finalized mainnet payment matches the sale amount and the official token, and a fresh CoinGecko check confirms the coin id, a trust score that is not broken, and pool liquidity. If CoinGecko cannot be reached and the saved check has expired, the verdict is `HOLD` with a retry message.

## Checks

```bash
npm test
npm run build
npm run smoke
```
