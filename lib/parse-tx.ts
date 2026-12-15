export type TokenBalanceLike = {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
};

export type ParsedLike = {
  meta: {
    err: unknown;
    preBalances: number[];
    postBalances: number[];
    preTokenBalances?: TokenBalanceLike[] | null;
    postTokenBalances?: TokenBalanceLike[] | null;
  } | null;
  accountKeys: unknown[];
};

export type Incoming = {
  nativeLamports: bigint;
  tokens: { mint: string; raw: bigint; decimals: number }[];
};

function asAddress(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (value && typeof value === "object") {
    if ("toBase58" in value && typeof (value as { toBase58: unknown }).toBase58 === "function") {
      return (value as { toBase58: () => string }).toBase58();
    }
    if ("pubkey" in value) return asAddress((value as { pubkey: unknown }).pubkey);
  }
  return null;
}

function toBigInt(value: number): bigint {
  if (!Number.isFinite(value)) return 0n;
  return BigInt(Math.trunc(value));
}

export function incomingFromParsed(tx: ParsedLike, vendor: string): Incoming | null {
  if (!tx.meta || tx.meta.err) return null;
  const vendorIndex = tx.accountKeys.findIndex((key) => asAddress(key) === vendor);
  let native = 0n;
  if (vendorIndex >= 0) {
    const pre = toBigInt(tx.meta.preBalances[vendorIndex] ?? 0);
    const post = toBigInt(tx.meta.postBalances[vendorIndex] ?? 0);
    if (post > pre) native = post - pre;
  }

  const preByKey = new Map<string, { raw: bigint; decimals: number }>();
  for (const balance of tx.meta.preTokenBalances ?? []) {
    if (balance.owner !== vendor) continue;
    const key = `${balance.accountIndex}:${balance.mint}`;
    preByKey.set(key, {
      raw: BigInt(balance.uiTokenAmount.amount),
      decimals: balance.uiTokenAmount.decimals,
    });
  }

  const totals = new Map<string, { raw: bigint; decimals: number }>();
  for (const balance of tx.meta.postTokenBalances ?? []) {
    if (balance.owner !== vendor) continue;
    const key = `${balance.accountIndex}:${balance.mint}`;
    const pre = preByKey.get(key)?.raw ?? 0n;
    const post = BigInt(balance.uiTokenAmount.amount);
    if (post <= pre) continue;
    const current = totals.get(balance.mint) ?? { raw: 0n, decimals: balance.uiTokenAmount.decimals };
    current.raw += post - pre;
    totals.set(balance.mint, current);
  }

  return {
    nativeLamports: native,
    tokens: [...totals.entries()].map(([mint, item]) => ({
      mint,
      raw: item.raw,
      decimals: item.decimals,
    })),
  };
}
