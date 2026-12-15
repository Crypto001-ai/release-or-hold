export const TOKEN_SYMBOLS = ["USDC", "USDT", "SOL", "JUP", "BONK"] as const;

export type TokenSymbol = (typeof TOKEN_SYMBOLS)[number];

export type CatalogToken = {
  symbol: TokenSymbol;
  name: string;
  mint: string;
  decimals: number;
  /** CoinGecko ids accepted as this token's onchain identity. */
  coinIds: string[];
  /** Id used by /simple/price. */
  priceId: string;
  /** SOL is paid as native lamports. The mint is wrapped SOL, used for identity checks. */
  native: boolean;
};

export const TOKENS: Record<TokenSymbol, CatalogToken> = {
  USDC: {
    symbol: "USDC",
    name: "USD Coin",
    mint: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v",
    decimals: 6,
    coinIds: ["usd-coin"],
    priceId: "usd-coin",
    native: false,
  },
  USDT: {
    symbol: "USDT",
    name: "Tether",
    mint: "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB",
    decimals: 6,
    coinIds: ["tether"],
    priceId: "tether",
    native: false,
  },
  SOL: {
    symbol: "SOL",
    name: "Solana",
    mint: "So11111111111111111111111111111111111111112",
    decimals: 9,
    coinIds: ["solana", "wrapped-solana"],
    priceId: "solana",
    native: true,
  },
  JUP: {
    symbol: "JUP",
    name: "Jupiter",
    mint: "JUPyiwrYJFskUPiHa7hkeR8VUtAeFoSYbKedZNsDvCN",
    decimals: 6,
    coinIds: ["jupiter-exchange-solana"],
    priceId: "jupiter-exchange-solana",
    native: false,
  },
  BONK: {
    symbol: "BONK",
    name: "Bonk",
    mint: "DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263",
    decimals: 5,
    coinIds: ["bonk"],
    priceId: "bonk",
    native: false,
  },
};

export function isTokenSymbol(value: string): value is TokenSymbol {
  return (TOKEN_SYMBOLS as readonly string[]).includes(value);
}

export function tokenBySymbol(symbol: string): CatalogToken | null {
  return isTokenSymbol(symbol) ? TOKENS[symbol] : null;
}

export function tokenByMint(mint: string): CatalogToken | null {
  return TOKEN_SYMBOLS.map((symbol) => TOKENS[symbol]).find((token) => token.mint === mint) ?? null;
}

/** Only these mints may trigger a paid CoinGecko lookup. */
export function isAcceptedMint(mint: string): boolean {
  return tokenByMint(mint) != null;
}
