import "server-only";

import { Connection, PublicKey } from "@solana/web3.js";
import { PUBLIC_SOLANA_RPC } from "./copy";
import { incomingFromParsed, type ParsedLike } from "./parse-tx";
import type { Finality, TransferEvent } from "./types";

let connection: Connection | null = null;

export function getConnection(): Connection {
  if (connection) return connection;
  connection = new Connection(rpcUrl(), {
    commitment: "confirmed",
    disableRetryOnRateLimit: false,
    fetch: (input, init) => fetch(input, { ...init, signal: AbortSignal.timeout(12_000) }),
  });
  return connection;
}

function rpcUrl(): string {
  const raw = process.env.SOLANA_RPC_URL?.trim();
  if (!raw) return PUBLIC_SOLANA_RPC;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:") return PUBLIC_SOLANA_RPC;
    return raw;
  } catch {
    return PUBLIC_SOLANA_RPC;
  }
}

function finalityOf(confirmation: string | null | undefined, err: unknown): Finality {
  if (err) return "failed";
  if (confirmation === "finalized" || confirmation === "confirmed" || confirmation === "processed") {
    return confirmation;
  }
  return "unknown";
}

type SigInfo = {
  signature: string;
  blockTime: number | null;
  err: unknown;
  confirmationStatus?: string | null;
};

async function signaturesSince(
  address: PublicKey,
  startedSec: number,
  pages: number,
): Promise<SigInfo[]> {
  const conn = getConnection();
  const found: SigInfo[] = [];
  let before: string | undefined;
  for (let page = 0; page < pages; page += 1) {
    const rows = await conn.getSignaturesForAddress(address, { limit: 20, before });
    if (rows.length === 0) break;
    let reachedOlder = false;
    for (const row of rows) {
      if ((row.blockTime ?? 0) < startedSec) {
        reachedOlder = true;
        continue;
      }
      found.push({
        signature: row.signature,
        blockTime: row.blockTime ?? null,
        err: row.err,
        confirmationStatus: row.confirmationStatus,
      });
    }
    if (reachedOlder || rows.length < 20) break;
    before = rows[rows.length - 1]?.signature;
  }
  return found;
}

export async function collectActivity(input: {
  reference: PublicKey;
  vendor: PublicKey;
  startedAt: number;
}): Promise<TransferEvent[]> {
  const startedSec = Math.floor(input.startedAt / 1000) - 90;
  const [referenceSigs, vendorSigs] = await Promise.all([
    signaturesSince(input.reference, startedSec, 1),
    signaturesSince(input.vendor, startedSec, 3),
  ]);

  const merged = new Map<string, SigInfo & { viaReference: boolean }>();
  for (const row of referenceSigs) merged.set(row.signature, { ...row, viaReference: true });
  for (const row of vendorSigs) {
    const previous = merged.get(row.signature);
    merged.set(row.signature, {
      ...row,
      viaReference: previous?.viaReference ?? false,
      confirmationStatus: row.confirmationStatus ?? previous?.confirmationStatus,
    });
  }

  const rows = [...merged.values()].slice(0, 16);
  if (rows.length === 0) return [];

  const conn = getConnection();
  const statuses = await conn.getSignatureStatuses(
    rows.map((row) => row.signature),
    { searchTransactionHistory: true },
  );

  const events: TransferEvent[] = [];
  for (let index = 0; index < rows.length; index += 4) {
    const chunk = rows.slice(index, index + 4);
    const parsed = await Promise.all(
      chunk.map(async (row, offset) => {
        const status = statuses.value[index + offset];
        const err = status?.err ?? row.err;
        const finality = finalityOf(status?.confirmationStatus ?? row.confirmationStatus, err);
        if (finality === "failed") {
          return {
            signature: row.signature,
            viaReference: row.viaReference,
            finality,
            nativeLamports: 0n,
            tokens: [],
            unparsed: false,
          } satisfies TransferEvent;
        }
        const tx = await conn.getParsedTransaction(row.signature, {
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        });
        if (!tx) {
          return {
            signature: row.signature,
            viaReference: row.viaReference,
            finality,
            nativeLamports: 0n,
            tokens: [],
            unparsed: true,
          } satisfies TransferEvent;
        }
        const incoming = incomingFromParsed(adapt(tx), input.vendor.toBase58());
        return {
          signature: row.signature,
          viaReference: row.viaReference,
          finality: tx.meta?.err ? "failed" : finality,
          nativeLamports: incoming?.nativeLamports ?? 0n,
          tokens: incoming?.tokens ?? [],
          unparsed: false,
        } satisfies TransferEvent;
      }),
    );
    events.push(...parsed);
  }
  return events;
}

function adapt(tx: NonNullable<Awaited<ReturnType<Connection["getParsedTransaction"]>>>): ParsedLike {
  return {
    meta: tx.meta
      ? {
          err: tx.meta.err,
          preBalances: tx.meta.preBalances,
          postBalances: tx.meta.postBalances,
          preTokenBalances: tx.meta.preTokenBalances?.map(adaptBalance) ?? [],
          postTokenBalances: tx.meta.postTokenBalances?.map(adaptBalance) ?? [],
        }
      : null,
    accountKeys: tx.transaction.message.accountKeys,
  };
}

function adaptBalance(balance: {
  accountIndex: number;
  mint: string;
  owner?: string;
  uiTokenAmount: { amount: string; decimals: number };
}) {
  return {
    accountIndex: balance.accountIndex,
    mint: balance.mint,
    owner: balance.owner,
    uiTokenAmount: {
      amount: balance.uiTokenAmount.amount,
      decimals: balance.uiTokenAmount.decimals,
    },
  };
}

export type SignatureInspection = {
  found: boolean;
  failed: boolean;
  finality: Finality;
  movements: { kind: "sol" | "token"; owner: string; mint: string | null; amount: string; decimals: number }[];
};

export async function inspectSignature(signature: string): Promise<SignatureInspection> {
  const conn = getConnection();
  const [status, tx] = await Promise.all([
    conn.getSignatureStatuses([signature], { searchTransactionHistory: true }),
    conn.getParsedTransaction(signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" }),
  ]);
  const row = status.value[0];
  if (!row && !tx) return { found: false, failed: false, finality: "unknown", movements: [] };
  const failed = Boolean(row?.err || tx?.meta?.err);
  const finality = finalityOf(row?.confirmationStatus, row?.err || tx?.meta?.err);
  if (!tx?.meta || failed) return { found: true, failed, finality, movements: [] };

  const keys = tx.transaction.message.accountKeys.map((key) => {
    if (typeof key === "string") return key;
    return key.pubkey.toBase58();
  });
  const movements: SignatureInspection["movements"] = [];
  keys.forEach((owner, index) => {
    const delta = (tx.meta?.postBalances[index] ?? 0) - (tx.meta?.preBalances[index] ?? 0);
    if (delta > 50_000) {
      movements.push({ kind: "sol", owner, mint: null, amount: String(Math.trunc(delta)), decimals: 9 });
    }
  });

  const pre = new Map<string, bigint>();
  for (const balance of tx.meta.preTokenBalances ?? []) {
    pre.set(`${balance.accountIndex}:${balance.mint}`, BigInt(balance.uiTokenAmount.amount));
  }
  for (const balance of tx.meta.postTokenBalances ?? []) {
    const before = pre.get(`${balance.accountIndex}:${balance.mint}`) ?? 0n;
    const after = BigInt(balance.uiTokenAmount.amount);
    if (after <= before || !balance.owner) continue;
    movements.push({
      kind: "token",
      owner: balance.owner,
      mint: balance.mint,
      amount: (after - before).toString(),
      decimals: balance.uiTokenAmount.decimals,
    });
  }
  return { found: true, failed: false, finality, movements: movements.slice(0, 8) };
}

export async function signatureFinality(signature: string): Promise<{ finality: Finality; err: boolean }> {
  const status = await getConnection().getSignatureStatuses([signature], { searchTransactionHistory: true });
  const row = status.value[0];
  if (!row) return { finality: "unknown", err: false };
  return { finality: finalityOf(row.confirmationStatus, row.err), err: Boolean(row.err) };
}
