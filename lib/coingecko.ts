import "server-only";

import { takeBudget, takeClientBudget } from "./budget";
import { createTtlCache } from "./cache";
import { coingeckoEndpoint, coingeckoRequestHeaders, readCoingeckoConfig } from "./config";
import { STALE_NOTICE } from "./copy";
import { isAcceptedMint, TOKENS, type TokenSymbol } from "./tokens";
import { emptyFacts, type TokenFacts } from "./types";

/** Solana's onchain network id is `solana`, checked live on 2026-12-12. */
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
  stale?: boolean;
  notice?: string;
};

async function fetchJson(url: string, headers: Record<string, string>): Promise<{ status: number; json: unknown }> {
  try {
    const response = await fetch(url, {
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(8_000),
    });
    const json = await response.json().catch(() => null);
    return { status: response.status, json };
  } catch (error) {
    console.error("coingecko fetch failed", error instanceof Error ? error.name : "error");
    return { status: 0, json: null };
  }
}

async function coingeckoGet(path: string): Promise<{ status: number; json: unknown; source: "coingecko" }> {
  const { baseUrl, apiKey } = readCoingeckoConfig();
  const remote = await fetchJson(coingeckoEndpoint(baseUrl, path), coingeckoRequestHeaders(apiKey));
  return { ...remote, source: "coingecko" };
}

function numberOrNull(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() && Number.isFinite(Number(value))) return Number(value);
  return null;
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value : null;
}

let pricesInFlight: Promise<PriceBook | null> | null = null;

export async function getPrices(request?: Request): Promise<PriceBook | null> {
  const cached = priceCache.getFresh("prices");
  if (cached) return cached;
  if (!pricesInFlight) {
    pricesInFlight = loadPrices(request).finally(() => {
      pricesInFlight = null;
    });
  }
  return pricesInFlight;
}

function stalePrices(): PriceBook | null {
  const saved = priceCache.getAny("prices");
  if (!saved) return null;
  const book: PriceBook = { ...saved.value, stale: true, notice: STALE_NOTICE };
  priceCache.set("prices", book, 15_000);
  return book;
}

async function loadPrices(request?: Request): Promise<PriceBook | null> {
  const allowed = request
    ? await takeClientBudget(request, "coingecko-prices", 6, 40)
    : await takeBudget("coingecko-prices:all", 40);
  if (!allowed) return stalePrices();
  readCoingeckoConfig();
  const ids = Object.values(TOKENS).map((token) => token.priceId).join(",");
  const remote = await coingeckoGet(`/simple/price?ids=${ids}&vs_currencies=ngn,usd&include_last_updated_at=true`);
  if (remote.status !== 200 || !remote.json || typeof remote.json !== "object") {
    console.error("coingecko prices unavailable", remote.status);
    return stalePrices();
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
    stale: false,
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

const tokenInFlight = new Map<string, Promise<TokenFacts>>();

export async function checkToken(mint: string, request?: Request): Promise<TokenFacts> {
  if (!isAcceptedMint(mint)) {
    return emptyFacts({ notFound: true, updatedAt: new Date().toISOString() });
  }
  const cached = tokenCache.getFresh(mint);
  if (cached) return cached;
  const existing = tokenInFlight.get(mint);
  if (existing) return existing;
  const pending = loadToken(mint, request).finally(() => {
    tokenInFlight.delete(mint);
  });
  tokenInFlight.set(mint, pending);
  return pending;
}

export async function readToken(mint: string, request?: Request): Promise<{ facts: TokenFacts; stale: boolean }> {
  const fresh = tokenCache.getFresh(mint);
  if (fresh && !fresh.unavailable) return { facts: fresh, stale: false };
  const facts = await checkToken(mint, request);
  if (!facts.unavailable) return { facts, stale: false };
  const saved = tokenCache.getAny(mint);
  if (saved && !saved.value.unavailable && !saved.value.notFound) {
    return { facts: saved.value, stale: true };
  }
  return { facts, stale: false };
}

async function loadToken(mint: string, request?: Request): Promise<TokenFacts> {
  const allowed = request
    ? await takeClientBudget(request, "coingecko-token", 10, 80)
    : await takeBudget("coingecko-token:all", 80);
  if (!allowed) {
    return emptyFacts({ unavailable: true, updatedAt: new Date().toISOString() });
  }

  let encoded = mint;
  try {
    encoded = encodeMint(mint);
  } catch {
    return emptyFacts({ notFound: true, updatedAt: new Date().toISOString() });
  }

  const [tokenRes, infoRes, poolsRes] = await Promise.all([
    coingeckoGet(`/onchain/networks/${SOLANA_NETWORK}/tokens/${encoded}`),
    coingeckoGet(`/onchain/networks/${SOLANA_NETWORK}/tokens/${encoded}/info`),
    coingeckoGet(`/onchain/networks/${SOLANA_NETWORK}/tokens/${encoded}/pools?page=1`),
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
