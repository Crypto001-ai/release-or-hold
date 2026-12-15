export type VerdictCode = "RELEASE" | "WAIT" | "HOLD";

export type Finality = "processed" | "confirmed" | "finalized" | "failed" | "unknown";

export type CheckState = "pass" | "fail" | "wait" | "skip";

export type Check = { label: string; state: CheckState };

export type TokenFacts = {
  unavailable: boolean;
  notFound: boolean;
  coingeckoCoinId: string | null;
  name: string | null;
  symbol: string | null;
  decimals: number | null;
  gtScore: number | null;
  gtVerified: boolean | null;
  honeypot: true | false | "unknown";
  mintAuthority: string | null;
  freezeAuthority: string | null;
  reserveUsd: number | null;
  pools: { name: string; dex: string | null; reserveUsd: number }[];
  updatedAt: string | null;
  source: "coingecko" | null;
};

export type TransferEvent = {
  signature: string;
  viaReference: boolean;
  finality: Finality;
  blockTime: number | null;
  nativeLamports: bigint;
  tokens: { mint: string; raw: bigint; decimals: number }[];
  unparsed: boolean;
};

export const MIN_RESERVE_USD = 25_000;

export function emptyFacts(overrides: Partial<TokenFacts> = {}): TokenFacts {
  return {
    unavailable: false,
    notFound: false,
    coingeckoCoinId: null,
    name: null,
    symbol: null,
    decimals: null,
    gtScore: null,
    gtVerified: null,
    honeypot: "unknown",
    mintAuthority: null,
    freezeAuthority: null,
    reserveUsd: null,
    pools: [],
    updatedAt: null,
    source: null,
    ...overrides,
  };
}
