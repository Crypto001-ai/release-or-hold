import "server-only";

import { createTtlCache } from "./cache";
import { allowUpstream } from "./rate-limit";
import { TOKENS, type TokenSymbol } from "./tokens";
import { emptyFacts, type TokenFacts } from "./types";

/**
 * Solana's onchain network id is `solana`.
 * Checked 2026-12-12 against live APIs:
 * GeckoTerminal GET /networks/solana/tokens/{usdc} returned 200,
 * GET /networks/sol/tokens/{usdc} returned 404,
 * and CoinGecko's onchain docs use the same `solana` id.
 * Public api.coingecko.com onchain routes currently return 401 without a key,
 * so those calls fall through to CoinGecko's public GeckoTerminal onchain API.
 */
const SOLANA_NETWORK = "solana";

const priceCache = createTtlCache<PriceBook>(4);
const tokenCache = createTtlCache<TokenFacts>(200);

export type PriceQuote = {
  symbol: TokenSymbol;
  coinId: string;
  mint: string;
  decimals: number;
  ngn: number | null;
  usd: number | null;
  available: boolean;
};

export type PriceBook = {
  updatedAt: string;
  attribution: "Powered by CoinGecko";
  prices: Record<TokenSymbol, PriceQuote>;
};

type Remote = { status: number; json: unknown; source: "coingecko" | "geckoterminal" };

let preferTerminal: boolean | null = null;
let modePromise: Promise<void> | null = null;

function coingeckoBase(): string {
  const fallback = "https://api.coingecko.com/api/v3";
  const raw = process.env.COINGECKO_API_BASE_URL?.trim();
  if (!raw) return fallback;
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== "https:" || (host !== "api.coingecko.com" && host !== "pro-api.coingecko.com")) {
      return fallback;
    }
    return raw.replace(/\/$/, "");
  } catch {
    return fallback;
  }
}

function coingeckoHeaders(): Record<string, string> {
  const headers: Record<string, string> = { accept: "application/json" };
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (!key) return headers;
  const pro = coingeckoBase().includes("pro-api.coingecko.com");
  headers[pro ? "x-cg-pro-api-key" : "x-cg-demo-api-key"] = key;
  return headers;
}

async function fetchJson(url: string, headers: Record<string, string>): Promise<{ status: number; json: unknown }> {
  if (!allowUpstream()) return { status: 429, json: null };
  try {
    const response = await fetch(url, {
      headers,
      cache: "no-store",
      signal: AbortSignal.timeout(8_000),
    });
    const json = await response.json().catch(() => null);
    return { status: response.status, json };
  } catch (error) {
    console.error("upstream fetch failed", error instanceof Error ? error.name : "error");
    return { status: 0, json: null };
  }
}

async function coingeckoGet(path: string): Promise<{ status: number; json: unknown }> {
  return fetchJson(`${coingeckoBase()}${path}`, coingeckoHeaders());
}

async function ensureOnchainMode(): Promise<void> {
  if (process.env.COINGECKO_API_KEY?.trim()) {
    preferTerminal = false;
    return;
  }
  if (preferTerminal !== null) return;
  if (!modePromise) {
    modePromise = (async () => {
      const probe = await coingeckoGet(`/onchain/networks/${SOLANA_NETWORK}`);
      preferTerminal = probe.status === 401 || probe.status === 403 || probe.status === 0;
    })();
  }
  await modePromise;
}

async function onchainGet(suffix: string): Promise<Remote> {
  await ensureOnchainMode();
  if (!preferTerminal) {
    const primary = await coingeckoGet(`/onchain/networks/${SOLANA_NETWORK}${suffix}`);
    if (primary.status !== 401 && primary.status !== 403) {
      return { ...primary, source: "coingecko" };
    }
    if (!process.env.COINGECKO_API_KEY?.trim()) preferTerminal = true;
  }
  const fallback = await fetchJson(`https://api.geckoterminal.com/api/v2/networks/${SOLANA_NETWORK}${suffix}`, {
    accept: "application/json",
  });
  return { ...fallback, source: "geckoterminal" };
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

export async function getPrices(): Promise<PriceBook | null> {
  const cached = priceCache.getFresh("prices");
  if (cached) return cached;

  const ids = Object.values(TOKENS).map((token) => token.priceId).join(",");
  const remote = await coingeckoGet(`/simple/price?ids=${ids}&vs_currencies=ngn,usd&include_last_updated_at=true`);
  if (remote.status !== 200 || !remote.json || typeof remote.json !== "object") {
    console.error("coingecko prices unavailable", remote.status);
    return null;
  }

  const body = remote.json as Record<string, { ngn?: number; usd?: number }>;
  const prices = {} as PriceBook["prices"];
  for (const token of Object.values(TOKENS)) {
    const row = body[token.priceId];
    const ngn = numberOrNull(row?.ngn);
    const usd = numberOrNull(row?.usd);
    prices[token.symbol] = {
      symbol: token.symbol,
      coinId: token.priceId,
      mint: token.mint,
      decimals: token.decimals,
      ngn,
      usd,
      available: ngn != null && ngn > 0 && usd != null && usd > 0,
    };
  }
  if (!Object.values(prices).some((quote) => quote.available)) return null;

  const book: PriceBook = {
    updatedAt: new Date().toISOString(),
    attribution: "Powered by CoinGecko",
    prices,
  };
  priceCache.set("prices", book, 60_000);
  return book;
}

type Attributes = Record<string, unknown>;

function attributesOf(json: unknown): Attributes | null {
  if (!json || typeof json !== "object") return null;
  const data = (json as { data?: unknown }).data;
  if (!data || typeof data !== "object") return null;
  if (Array.isArray(data)) return null;
  const attributes = (data as { attributes?: unknown }).attributes;
  return attributes && typeof attributes === "object" ? (attributes as Attributes) : null;
}

function poolsOf(json: unknown): TokenFacts["pools"] {
  if (!json || typeof json !== "object") return [];
  const data = (json as { data?: unknown }).data;
  if (!Array.isArray(data)) return [];
  const pools: TokenFacts["pools"] = [];
  for (const row of data) {
    if (!row || typeof row !== "object") continue;
    const attributes = (row as { attributes?: unknown }).attributes;
    if (!attributes || typeof attributes !== "object") continue;
    const record = attributes as Attributes;
    const reserve = numberOrNull(record.reserve_in_usd);
    if (reserve == null) continue;
    const relationships = (row as { relationships?: { dex?: { data?: { id?: unknown } } } }).relationships;
    const dex = stringOrNull(relationships?.dex?.data?.id);
    pools.push({
      name: stringOrNull(record.name) ?? "Pool",
      dex: dex ? dex.replace(/-/g, " ") : null,
      reserveUsd: reserve,
    });
  }
  return pools.sort((a, b) => b.reserveUsd - a.reserveUsd).slice(0, 3);
}

function honeypotOf(value: unknown): TokenFacts["honeypot"] {
  if (value === true || value === "true") return true;
  if (value === false || value === "false") return false;
  return "unknown";
}

function encodeMint(mint: string): string {
  if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) {
    throw new Error("Invalid mint.");
  }
  return encodeURIComponent(mint);
}

export async function checkToken(mint: string): Promise<TokenFacts> {
  const cached = tokenCache.getFresh(mint);
  if (cached) return cached;

  let encoded = mint;
  try {
    encoded = encodeMint(mint);
  } catch {
    return emptyFacts({ notFound: true, updatedAt: new Date().toISOString() });
  }

  const [tokenRes, infoRes, poolsRes] = await Promise.all([
    onchainGet(`/tokens/${encoded}`),
    onchainGet(`/tokens/${encoded}/info`),
    onchainGet(`/tokens/${encoded}/pools?page=1`),
  ]);

  const statuses = [tokenRes.status, infoRes.status, poolsRes.status];
  const tokenAttrs = tokenRes.status === 200 ? attributesOf(tokenRes.json) : null;
  const infoAttrs = infoRes.status === 200 ? attributesOf(infoRes.json) : null;
  const sawData = Boolean(tokenAttrs || infoAttrs);
  const sawOutage = statuses.some((status) => status === 0 || status === 429 || status >= 500);
  if (!sawData && sawOutage) {
    console.error("token check unavailable", statuses.join(","));
    return emptyFacts({ unavailable: true, updatedAt: new Date().toISOString() });
  }
  if (!sawData) {
    const facts = emptyFacts({ notFound: true, updatedAt: new Date().toISOString(), source: tokenRes.source });
    tokenCache.set(mint, facts, 5 * 60_000);
    return facts;
  }

  const pools = poolsRes.status === 200 ? poolsOf(poolsRes.json) : [];
  const poolSum = pools.reduce((sum, pool) => sum + pool.reserveUsd, 0);
  const reserve = numberOrNull(tokenAttrs?.total_reserve_in_usd) ?? (poolSum > 0 ? poolSum : null);
  const facts: TokenFacts = {
    unavailable: false,
    notFound: false,
    coingeckoCoinId: stringOrNull(infoAttrs?.coingecko_coin_id) ?? stringOrNull(tokenAttrs?.coingecko_coin_id),
    name: stringOrNull(infoAttrs?.name) ?? stringOrNull(tokenAttrs?.name),
    symbol: stringOrNull(infoAttrs?.symbol) ?? stringOrNull(tokenAttrs?.symbol),
    decimals: numberOrNull(infoAttrs?.decimals) ?? numberOrNull(tokenAttrs?.decimals),
    gtScore: numberOrNull(infoAttrs?.gt_score),
    gtVerified: typeof infoAttrs?.gt_verified === "boolean" ? infoAttrs.gt_verified : null,
    honeypot: honeypotOf(infoAttrs?.is_honeypot),
    mintAuthority: stringOrNull(infoAttrs?.mint_authority),
    freezeAuthority: stringOrNull(infoAttrs?.freeze_authority),
    reserveUsd: reserve,
    pools,
    updatedAt: new Date().toISOString(),
    source: infoRes.status === 200 ? infoRes.source : tokenRes.source,
  };

  if (!facts.coingeckoCoinId && !facts.name && facts.reserveUsd == null) {
    const missingFacts = emptyFacts({ notFound: true, updatedAt: facts.updatedAt, source: facts.source });
    tokenCache.set(mint, missingFacts, 5 * 60_000);
    return missingFacts;
  }

  tokenCache.set(mint, facts, 5 * 60_000);
  return facts;
}
