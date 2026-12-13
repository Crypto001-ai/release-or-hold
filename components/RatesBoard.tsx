"use client";

import { useEffect, useState } from "react";
import { Attribution } from "@/components/Attribution";
import { STALE_NOTICE } from "@/lib/copy";
import { formatNgn, formatRate, streetNgnPerToken } from "@/lib/money";
import { TOKENS, type TokenSymbol } from "@/lib/tokens";
import { loadVendorSettings } from "@/lib/vendor-settings";

type Quote = { symbol: TokenSymbol; ngn: number | null; usd: number | null; available: boolean; mint: string };
type Badge = { ok: boolean; gtScore: number | null; reserveText: string | null; unavailable: boolean; issue: string | null };

export function RatesBoard() {
  const [tokens, setTokens] = useState<TokenSymbol[]>([...loadVendorSettings().tokens]);
  const [bufferPct, setBufferPct] = useState(3.5);
  const [quotes, setQuotes] = useState<Record<string, Quote> | null>(null);
  const [badges, setBadges] = useState<Record<string, Badge>>({});
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [visible, setVisible] = useState(true);
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    const settings = loadVendorSettings();
    setTokens(settings.tokens);
    setBufferPct(settings.bufferPct);
  }, []);

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    const onVisible = () => setVisible(document.visibilityState === "visible");
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    let stop = false;
    async function load() {
      try {
        const response = await fetch("/api/coingecko/prices", { cache: "no-store" });
        const data = (await response.json()) as {
          error?: string;
          updatedAt?: string;
          stale?: boolean;
          notice?: string;
          prices?: Record<string, Quote>;
        };
        if (stop) return;
        if (data.prices) {
          setQuotes(data.prices);
          setUpdatedAt(data.updatedAt ? Date.parse(data.updatedAt) : Date.now());
          setNotice(data.stale ? data.notice || STALE_NOTICE : null);
          if (response.ok) setError(null);
          return;
        }
        setError(data.error || "Live rates are unavailable.");
      } catch {
        if (!stop) setError("Live rates are unavailable.");
      }
    }
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [visible]);

  useEffect(() => {
    if (!visible) return;
    let stop = false;
    async function loadBadges() {
      const entries = await Promise.all(
        tokens.map(async (symbol) => {
          const response = await fetch(`/api/coingecko/token-check?mint=${TOKENS[symbol].mint}`, { cache: "no-store" });
          const data = (await response.json()) as {
            ok?: boolean;
            unavailable?: boolean;
            security?: { gtScore?: number | null };
            liquidity?: { reserveText?: string | null };
            issues?: string[];
            error?: string;
            stale?: boolean;
            notice?: string;
          };
          if (data.stale) setNotice(data.notice || STALE_NOTICE);
          const badge: Badge = {
            ok: Boolean(data.ok),
            gtScore: data.security?.gtScore ?? null,
            reserveText: data.liquidity?.reserveText ?? null,
            unavailable: Boolean(data.unavailable) || !response.ok,
            issue: data.issues?.[0] || data.error || null,
          };
          return [symbol, badge] as const;
        }),
      );
      if (!stop) setBadges(Object.fromEntries(entries));
    }
    void loadBadges();
    const timer = setInterval(loadBadges, 5 * 60_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, [tokens, visible]);

  const usdc = quotes?.USDC;
  const dollar = usdc?.ngn ? streetNgnPerToken(usdc.ngn, bufferPct) : null;
  const remaining = updatedAt == null ? null : Math.max(0, 60 - Math.floor((now - updatedAt) / 1000));

  return (
    <main>
      <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Street rates</p>
      <h1 className="mt-1 font-display text-4xl font-semibold">Rates</h1>
      <p className="mt-2 text-sm text-stone-600">Your accepted tokens, with the {bufferPct}% street buffer.</p>
      <section className="mt-5 rounded-[28px] border border-line bg-card p-5">
        <p className="text-sm text-stone-500">$1</p>
        <p className="font-display text-4xl">{dollar == null ? "—" : formatNgn(dollar)}</p>
        <p className="mt-1 text-xs text-stone-500">
          {remaining == null ? "Waiting for CoinGecko…" : `Refresh in ${remaining}s`}
          {updatedAt ? ` · ${new Date(updatedAt).toLocaleTimeString()}` : ""}
        </p>
        <Attribution className="mt-3 text-stone-500" />
        {notice ? <p className="mt-3 text-sm text-clay">{notice}</p> : null}
        {error ? <p className="mt-3 text-sm text-clay">{error}</p> : null}
      </section>
      <ul className="mt-4 space-y-3">
        {tokens.map((symbol) => {
          const quote = quotes?.[symbol];
          const street = quote?.ngn ? streetNgnPerToken(quote.ngn, bufferPct) : null;
          const badge = badges[symbol];
          return (
            <li key={symbol} className="rounded-[24px] border border-line bg-card px-4 py-4">
              <div className="flex items-baseline justify-between gap-3">
                <p className="text-lg font-semibold">{symbol}</p>
                <p className="font-display text-2xl">{street == null ? "—" : `₦${formatRate(street)}`}</p>
              </div>
              <p className="mt-2 text-sm text-stone-600">{badgeLabel(badge)}</p>
            </li>
          );
        })}
      </ul>
    </main>
  );
}

function badgeLabel(badge: Badge | undefined): string {
  if (!badge) return "Checking CoinGecko…";
  if (badge.unavailable) return "CoinGecko check unavailable";
  if (!badge.ok) return badge.issue || "Not cleared";
  const score = badge.gtScore == null ? "Verified" : `Verified · score ${badge.gtScore}`;
  return badge.reserveText ? `${score} · pools ${badge.reserveText}` : score;
}
