"use client";

import "@/lib/browser-buffer";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Attribution } from "@/components/Attribution";
import { STALE_NOTICE } from "@/lib/copy";
import {
  decimalToRaw,
  formatNgn,
  formatRate,
  formatRaw,
  formatTokenAmount,
  ngnToTokenRaw,
  streetNgnPerToken,
} from "@/lib/money";
import { parseAddress } from "@/lib/keys";
import { type TokenSymbol } from "@/lib/tokens";
import { loadVendorSettings, SALE_KEY, saveVendorSettings } from "@/lib/vendor-settings";

type Quote = { ngn: number | null; available: boolean; mint: string; decimals: number };

export function Calculator() {
  const router = useRouter();
  const [settings, setSettings] = useState(loadVendorSettings);
  const [token, setToken] = useState<TokenSymbol>(settings.tokens[0] ?? "USDC");
  const [direction, setDirection] = useState<"ngn" | "token">("ngn");
  const [amount, setAmount] = useState("");
  const [quotes, setQuotes] = useState<Record<string, Quote> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [visible, setVisible] = useState(true);
  const [wallet, setWallet] = useState(settings.wallet);

  useEffect(() => {
    const stored = loadVendorSettings();
    setSettings(stored);
    setWallet(stored.wallet);
    if (!stored.tokens.includes(token) && stored.tokens[0]) setToken(stored.tokens[0]);
  }, [token]);

  useEffect(() => {
    const onVisible = () => setVisible(document.visibilityState === "visible");
    onVisible();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, []);

  useEffect(() => {
    if (!visible) return;
    let stop = false;
    async function load() {
      try {
        const response = await fetch("/api/coingecko/prices", { cache: "no-store" });
        const data = (await response.json()) as {
          error?: string;
          stale?: boolean;
          notice?: string;
          prices?: Record<string, Quote>;
        };
        if (stop) return;
        if (data.prices) {
          setQuotes(data.prices);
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

  const quote = quotes?.[token];
  const street = quote?.ngn ? streetNgnPerToken(quote.ngn, settings.bufferPct) : null;
  const figure = useMemo(() => {
    if (!quote?.ngn || !quote.available) return null;
    const value = Number(amount);
    if (!Number.isFinite(value) || value <= 0) return null;
    try {
      if (direction === "ngn") {
        const raw = ngnToTokenRaw(value, quote.ngn, settings.bufferPct, quote.decimals);
        return { ngn: value, amount: formatRaw(raw, quote.decimals) };
      }
      const raw = decimalToRaw(amount, quote.decimals);
      if (!raw) return null;
      const ngn = value * streetNgnPerToken(quote.ngn, settings.bufferPct);
      return { ngn, amount: formatRaw(raw, quote.decimals) };
    } catch {
      return null;
    }
  }, [amount, direction, quote, settings.bufferPct]);

  async function createLink() {
    if (!figure) return;
    const address = parseAddress(wallet.trim());
    if (!address) {
      setError("Add your Solana address to create a pay link.");
      return;
    }
    const nextSettings = { ...settings, wallet: address.toBase58() };
    saveVendorSettings(nextSettings);
    setSettings(nextSettings);
    setError(null);
    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          vendorWallet: address.toBase58(),
          token,
          ngnAmount: figure.ngn,
          streetBufferPct: settings.bufferPct,
        }),
      });
      const data = (await response.json()) as {
        error?: string;
        id?: string;
        shortPath?: string;
        reference?: string;
        vendorWallet?: string;
        mint?: string;
        tokenAmount?: string;
        ngnAmount?: number;
        startedAt?: number;
        streetRate?: number;
        expiresAt?: number;
      };
      if (!response.ok || !data.id || !data.shortPath) {
        setError(data.error || "Could not create the pay link.");
        return;
      }
      sessionStorage.setItem(
        SALE_KEY,
        JSON.stringify({
          id: data.id,
          reference: data.reference,
          vendorWallet: data.vendorWallet,
          expectedMint: data.mint,
          expectedAmount: data.tokenAmount,
          expectedNgn: data.ngnAmount,
          startedAt: data.startedAt,
          token,
          payUrl: `${window.location.origin}${data.shortPath}`,
          rate: data.streetRate,
          exp: data.expiresAt,
        }),
      );
      router.push("/");
    } catch {
      setError("Could not create the pay link.");
    }
  }

  return (
    <main>
      <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Converter</p>
      <h1 className="mt-1 font-display text-4xl font-semibold">Calculator</h1>
      <p className="mt-2 text-sm text-stone-600">Turn naira into the exact token amount, with your street buffer.</p>
      <section className="mt-5 rounded-[28px] border border-line bg-card p-5">
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setDirection("ngn")}
            className={`min-h-11 rounded-full text-sm ${direction === "ngn" ? "bg-ink text-[#f6f1e8]" : "border border-line"}`}
          >
            Start with ₦
          </button>
          <button
            type="button"
            onClick={() => setDirection("token")}
            className={`min-h-11 rounded-full text-sm ${direction === "token" ? "bg-ink text-[#f6f1e8]" : "border border-line"}`}
          >
            Start with token
          </button>
        </div>
        <label className="mt-4 block text-sm" htmlFor="calc-amount">
          {direction === "ngn" ? "Naira amount" : `${token} amount`}
          <input
            id="calc-amount"
            inputMode="decimal"
            value={amount}
            onChange={(event) => setAmount(event.target.value.replace(/[^\d.]/g, ""))}
            placeholder="0"
            className="mt-2 w-full bg-transparent font-display text-5xl outline-none"
          />
        </label>
        <div className="mt-3 flex flex-wrap gap-2">
          {settings.tokens.map((symbol) => (
            <button
              key={symbol}
              type="button"
              onClick={() => setToken(symbol)}
              className={`min-h-10 rounded-full px-3 text-sm ${token === symbol ? "bg-ink text-[#f6f1e8]" : "border border-line"}`}
            >
              {symbol}
            </button>
          ))}
        </div>
        <div className="mt-5 rounded-2xl bg-[#f6f1e8] px-4 py-3 text-sm">
          <p className="flex justify-between gap-3">
            <span>Ask the buyer for</span>
            <span className="font-semibold">{figure ? `${formatTokenAmount(figure.amount)} ${token}` : "—"}</span>
          </p>
          <p className="mt-2 flex justify-between gap-3">
            <span>Naira after buffer</span>
            <span className="font-semibold">{figure ? formatNgn(figure.ngn) : "—"}</span>
          </p>
          <p className="mt-2 text-stone-500">
            CoinGecko {quote?.ngn ? `₦${formatRate(quote.ngn)}` : "—"} / {token} · street{" "}
            {street == null ? "—" : `₦${formatRate(street)}`} · buffer {settings.bufferPct}%
          </p>
          <Attribution className="mt-3 text-stone-500" />
          {notice ? <p className="mt-2 text-sm text-clay">{notice}</p> : null}
        </div>
        {!parseAddress(wallet) ? (
          <label className="mt-4 block text-sm" htmlFor="calc-wallet">
            Your Solana address
            <input
              id="calc-wallet"
              value={wallet}
              onChange={(event) => setWallet(event.target.value.trim())}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Wallet that should receive the payment"
              className="mt-2 w-full rounded-2xl border border-line bg-white px-3 py-3 text-base outline-none focus:border-ink"
            />
          </label>
        ) : null}
        {error ? <p className="mt-3 text-sm text-clay">{error}</p> : null}
        <button
          type="button"
          onClick={createLink}
          disabled={!figure}
          className="mt-4 min-h-14 w-full rounded-full bg-ink text-base font-semibold text-[#f6f1e8] disabled:opacity-40"
        >
          Create Pay Link
        </button>
      </section>
    </main>
  );
}
