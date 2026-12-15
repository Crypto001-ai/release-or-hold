import "server-only";

import { Connection, PublicKey } from "@solana/web3.js";
import { readSolanaRpcUrl } from "./config";
import { incomingFromParsed, type ParsedLike } from "./parse-tx";
import type { Finality, TransferEvent } from "./types";

let connection: Connection | null = null;
let connectionUrl = "";

export function getConnection(): Connection {
  const url = readSolanaRpcUrl();
  if (connection && connectionUrl === url) return connection;
  connectionUrl = url;
  connection = new Connection(url, {
    commitment: "confirmed",
    disableRetryOnRateLimit: false,
    fetch: (input, init) => fetch(input, { ...init, redirect: "error", signal: AbortSignal.timeout(12_000) }),
  });
  return connection;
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

const parsedCache = new Map<string, { at: number; event: TransferEvent }>();

function remember(event: TransferEvent) {
  if (event.finality !== "finalized" || event.unparsed) return;
  parsedCache.set(event.signature, { at: Date.now(), event });
  if (parsedCache.size <= 200) return;
  const oldest = [...parsedCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
  if (oldest) parsedCache.delete(oldest[0]);
}

function cachedEvent(signature: string, viaReference: boolean): TransferEvent | null {
  const hit = parsedCache.get(signature);
  if (!hit || Date.now() - hit.at > 3 * 60_000) return null;
  return { ...hit.event, viaReference };
}

async function signaturesSince(address: PublicKey, startedSec: number, limit: number): Promise<SigInfo[]> {
  const rows = await getConnection().getSignaturesForAddress(address, { limit });
  return rows
    .filter((row) => (row.blockTime ?? 0) >= startedSec)
    .map((row) => ({
      signature: row.signature,
      blockTime: row.blockTime ?? null,
      err: row.err,
      confirmationStatus: row.confirmationStatus,
    }));
}

const activityCache = new Map<string, { at: number; events: TransferEvent[] }>();
const activityFlight = new Map<string, Promise<TransferEvent[]>>();

export async function collectActivity(input: {
  reference: PublicKey;
  vendor: PublicKey;
  startedAt: number;
}): Promise<TransferEvent[]> {
  const key = input.reference.toBase58();
  const hit = activityCache.get(key);
  if (hit && Date.now() - hit.at < 3_000) return hit.events;
  const flight = activityFlight.get(key);
  if (flight) return flight;
  const pending = loadActivity(input)
    .then((events) => {
      activityCache.set(key, { at: Date.now(), events });
      return events;
    })
    .finally(() => {
      activityFlight.delete(key);
    });
  activityFlight.set(key, pending);
  return pending;
}

async function loadActivity(input: {
  reference: PublicKey;
  vendor: PublicKey;
  startedAt: number;
}): Promise<TransferEvent[]> {
  const startedSec = Math.floor(input.startedAt / 1000) - 90;
  const [referenceSigs, vendorSigs] = await Promise.all([
    signaturesSince(input.reference, startedSec, 5),
    signaturesSince(input.vendor, startedSec, 8),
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

  const rows = [...merged.values()].slice(0, 8);
  if (rows.length === 0) return [];

  const cached: TransferEvent[] = [];
  const fresh = rows.filter((row) => {
    const hit = cachedEvent(row.signature, row.viaReference);
    if (!hit) return true;
    cached.push({ ...hit, blockTime: hit.blockTime ?? row.blockTime });
    return false;
  });
  if (fresh.length === 0) return cached;

  const conn = getConnection();
  const statuses = await conn.getSignatureStatuses(
    fresh.map((row) => row.signature),
    { searchTransactionHistory: true },
  );

  const events: TransferEvent[] = [...cached];
  for (let index = 0; index < fresh.length; index += 4) {
    const chunk = fresh.slice(index, index + 4);
    const parsed = await Promise.all(
      chunk.map(async (row, offset) => {
        const status = statuses.value[index + offset];
        const err = status?.err ?? row.err;
        const finality = finalityOf(status?.confirmationStatus ?? row.confirmationStatus, err);
        const base = {
          signature: row.signature,
          viaReference: row.viaReference,
          blockTime: row.blockTime,
          nativeLamports: 0n,
          tokens: [] as TransferEvent["tokens"],
          unparsed: false,
        };
        if (finality === "failed") {
          return { ...base, finality } satisfies TransferEvent;
        }
        const tx = await conn.getParsedTransaction(row.signature, {
          maxSupportedTransactionVersion: 0,
          commitment: "confirmed",
        });
        if (!tx) return { ...base, finality, unparsed: true } satisfies TransferEvent;
        const incoming = incomingFromParsed(adapt(tx), input.vendor.toBase58());
        const event = {
          ...base,
          finality: tx.meta?.err ? "failed" : finality,
          nativeLamports: incoming?.nativeLamports ?? 0n,
          tokens: incoming?.tokens ?? [],
        } satisfies TransferEvent;
        remember(event);
        return event;
      }),
    );
    events.push(...parsed);
    if (events.some((event) => event.viaReference && event.finality === "finalized" && !event.unparsed)) break;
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

const inspectionCache = new Map<string, { at: number; value: SignatureInspection }>();
const inspectionFlight = new Map<string, Promise<SignatureInspection>>();

export async function inspectSignature(signature: string): Promise<SignatureInspection> {
  const hit = inspectionCache.get(signature);
  if (hit && Date.now() - hit.at < 20_000) return hit.value;
  const flight = inspectionFlight.get(signature);
  if (flight) return flight;
  const pending = loadInspection(signature)
    .then((value) => {
      inspectionCache.set(signature, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      inspectionFlight.delete(signature);
    });
  inspectionFlight.set(signature, pending);
  return pending;
}

async function loadInspection(signature: string): Promise<SignatureInspection> {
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

const finalityCache = new Map<string, { at: number; value: { finality: Finality; err: boolean } }>();
const finalityFlight = new Map<string, Promise<{ finality: Finality; err: boolean }>>();

export function peekFinality(signature: string, maxAge = 2_000): { finality: Finality; err: boolean } | null {
  const hit = finalityCache.get(signature);
  if (!hit || Date.now() - hit.at > maxAge) return null;
  return hit.value;
}

export async function signatureFinality(signature: string): Promise<{ finality: Finality; err: boolean }> {
  const fresh = peekFinality(signature);
  if (fresh) return fresh;
  const flight = finalityFlight.get(signature);
  if (flight) return flight;
  const pending = loadFinality(signature)
    .then((value) => {
      finalityCache.set(signature, { at: Date.now(), value });
      return value;
    })
    .finally(() => {
      finalityFlight.delete(signature);
    });
  finalityFlight.set(signature, pending);
  return pending;
}

async function loadFinality(signature: string): Promise<{ finality: Finality; err: boolean }> {
  const status = await getConnection().getSignatureStatuses([signature], { searchTransactionHistory: true });
  const row = status.value[0];
  if (!row) return { finality: "unknown", err: false };
  return { finality: finalityOf(row.confirmationStatus, row.err), err: Boolean(row.err) };
}
