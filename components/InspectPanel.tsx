"use client";

import "@/lib/browser-buffer";

import { useState } from "react";
import { Keypair } from "@solana/web3.js";
import { Attribution } from "@/components/Attribution";
import { VerdictCard } from "@/components/VerdictCard";
import { formatUsdCompact } from "@/lib/money";
import { TOKENS } from "@/lib/tokens";
import type { VerdictCode } from "@/lib/types";

type InspectResponse = {
  kind: "mint" | "signature";
  verdict: VerdictCode;
  tone: "bad" | "pending" | "listed" | "final";
  releaseGoods: boolean;
  reason: string;
  token: {
    coingeckoCoinId: string | null;
    name: string | null;
    symbol: string | null;
    gtScore: number | null;
    honeypot: true | false | "unknown";
    reserveUsd: number | null;
    pools: { name: string; dex: string | null; reserveUsd: number }[];
    ok: boolean;
    issues: string[];
    notes: string[];
    unavailable: boolean;
  } | null;
  transaction: {
    signature: string;
    explorer: string;
    finality: string;
    failed: boolean;
    movements: { kind: string; owner: string; mint: string | null; amount: string }[];
  } | null;
  attribution?: string;
  error?: string;
};

function short(value: string): string {
  return value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
}

export function InspectPanel() {
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<InspectResponse | null>(null);

  async function run(value: string) {
    const text = value.trim();
    if (!text) return;
    setPending(true);
    setError(null);
    try {
      const response = await fetch("/api/inspect", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: text }),
      });
      const data = (await response.json()) as InspectResponse;
      if (!response.ok) {
        setResult(null);
        setError(data.error || data.reason || "The check did not finish.");
        return;
      }
      setResult(data);
    } catch {
      setResult(null);
      setError("The check could not be reached. Try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="mt-10 rounded-[28px] border border-line bg-card p-5">
      <h2 className="font-display text-2xl font-semibold">Test a real token or transaction</h2>
      <p className="mt-2 text-sm leading-relaxed text-stone-600">
        Paste any Solana token address or transaction. This uses live CoinGecko and Solana data. A listed token is not a payment.
      </p>
      <label className="mt-4 block text-sm" htmlFor="inspect-query">
        Token address or transaction
        <textarea
          id="inspect-query"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          rows={3}
          placeholder="Mint address or signature"
          className="mt-2 w-full resize-none rounded-2xl border border-line bg-white px-3 py-3 text-base outline-none focus:border-ink"
        />
      </label>
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={() => run(query)}
          disabled={pending || !query.trim()}
          className="col-span-2 min-h-12 rounded-full bg-ink px-4 text-sm font-semibold text-[#f6f1e8] disabled:opacity-40"
        >
          {pending ? "Checking…" : "Check live"}
        </button>
        <button
          type="button"
          onClick={() => {
            setQuery(TOKENS.USDC.mint);
            void run(TOKENS.USDC.mint);
          }}
          className="min-h-11 rounded-full border border-line px-3 text-sm"
        >
          Try official USDC
        </button>
        <button
          type="button"
          onClick={() => {
            const mint = Keypair.generate().publicKey.toBase58();
            setQuery(mint);
            void run(mint);
          }}
          className="min-h-11 rounded-full border border-line px-3 text-sm"
        >
          Try a random address
        </button>
      </div>
      {error ? <p className="mt-4 text-sm text-clay">{error}</p> : null}
      {result ? (
        <div className="mt-5">
          {result.tone === "listed" || result.tone === "final" ? (
            <div className="rounded-[24px] border border-moss/30 bg-[#f3faf6] p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-moss">
                {result.tone === "listed" ? "Listed on CoinGecko" : "Finalized on Solana"}
              </p>
              <p className="mt-2 text-base leading-snug">{result.reason}</p>
            </div>
          ) : (
            <VerdictCard verdict={result.verdict} reason={result.reason} />
          )}
          {result.token ? (
            <div className="mt-4 text-sm text-stone-700">
              <p>
                {result.token.coingeckoCoinId
                  ? `${result.token.name || "Listed token"} · ${result.token.coingeckoCoinId}`
                  : "No CoinGecko listing for this address."}
              </p>
              <p className="mt-1">
                Trust score {result.token.gtScore ?? "—"} · Honeypot{" "}
                {result.token.honeypot === true ? "yes" : result.token.honeypot === false ? "no" : "not available"}
              </p>
              <p className="mt-1">
                Pools {result.token.reserveUsd == null ? "unknown" : formatUsdCompact(result.token.reserveUsd)}
              </p>
              {result.token.notes.slice(0, 2).map((note) => (
                <p key={note} className="mt-1 text-stone-500">
                  {note}
                </p>
              ))}
              <Attribution className="mt-3 text-stone-500" />
            </div>
          ) : null}
          {result.transaction ? (
            <div className="mt-4 text-sm">
              <p>Solana status: {result.transaction.finality}</p>
              {result.transaction.movements.slice(0, 4).map((movement) => (
                <p key={`${movement.owner}-${movement.mint}-${movement.amount}`} className="mt-1 text-stone-600">
                  {short(movement.owner)} received {movement.amount} {movement.kind === "sol" ? "SOL" : "tokens"}
                </p>
              ))}
              <a
                href={result.transaction.explorer}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-block underline"
              >
                View on Solana Explorer
              </a>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
