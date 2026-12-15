"use client";

import "@/lib/browser-buffer";

import { useEffect, useMemo, useState } from "react";
import { Attribution } from "@/components/Attribution";
import { InspectPanel } from "@/components/InspectPanel";
import { VerdictCard } from "@/components/VerdictCard";
import { telegramShare, whatsappShare } from "@/lib/links";
import {
  formatNgn,
  formatRate,
  formatRaw,
  formatTokenAmount,
  ngnToTokenRaw,
  streetNgnPerToken,
} from "@/lib/money";
import { parseAddress } from "@/lib/keys";
import { TOKEN_SYMBOLS, TOKENS, tokenBySymbol, type TokenSymbol } from "@/lib/tokens";
import type { Check, VerdictCode } from "@/lib/types";

type Settings = {
  wallet: string;
  bufferPct: number;
  tokens: TokenSymbol[];
};

type Quote = {
  symbol: TokenSymbol;
  ngn: number | null;
  usd: number | null;
  available: boolean;
  mint: string;
  decimals: number;
};

type ActiveSale = {
  id: string;
  reference: string;
  vendorWallet: string;
  expectedMint: string;
  expectedAmount: string;
  expectedNgn: number;
  startedAt: number;
  token: TokenSymbol;
  payUrl: string;
  rate: number;
  exp: number;
};

type VerdictResponse = {
  verdict: VerdictCode;
  reason: string;
  warnings?: string[];
  explorer?: string | null;
  checks?: Check[];
  token?: unknown;
  attribution?: string | null;
  rpcError?: boolean;
  terminal?: boolean;
  error?: string;
};

const SETTINGS_KEY = "roh.settings.v1";
const SALE_KEY = "roh.sale.v1";
const DEFAULT_SETTINGS: Settings = {
  wallet: "",
  bufferPct: 3.5,
  tokens: [...TOKEN_SYMBOLS],
};

function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const tokens = Array.isArray(parsed.tokens)
      ? parsed.tokens.filter((token): token is TokenSymbol => TOKEN_SYMBOLS.includes(token as TokenSymbol))
      : DEFAULT_SETTINGS.tokens;
    const buffer = Number(parsed.bufferPct);
    return {
      wallet: typeof parsed.wallet === "string" ? parsed.wallet : "",
      bufferPct: Number.isFinite(buffer) ? Math.min(20, Math.max(0, buffer)) : 3.5,
      tokens: tokens.length > 0 ? tokens : DEFAULT_SETTINGS.tokens,
    };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

function shortAddress(value: string): string {
  return value.length > 12 ? `${value.slice(0, 4)}…${value.slice(-4)}` : value;
}

export function VendorDesk() {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [ready, setReady] = useState(false);
  const [quotes, setQuotes] = useState<Quote[] | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [ngnText, setNgnText] = useState("");
  const [token, setToken] = useState<TokenSymbol>("USDC");
  const [sale, setSale] = useState<ActiveSale | null>(null);
  const [verdict, setVerdict] = useState<VerdictResponse | null>(null);
  const [copied, setCopied] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const stored = loadSettings();
    setSettings(stored);
    if (!stored.tokens.includes("USDC") && stored.tokens[0]) setToken(stored.tokens[0]);
    try {
      const saved = sessionStorage.getItem(SALE_KEY);
      if (saved) setSale(JSON.parse(saved) as ActiveSale);
    } catch {
      sessionStorage.removeItem(SALE_KEY);
    }
    setReady(true);
  }, []);

  useEffect(() => {
    if (!ready) return;
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  }, [ready, settings]);

  useEffect(() => {
    let stop = false;
    async function load() {
      try {
        const response = await fetch("/api/coingecko/prices", { cache: "no-store" });
        const data = (await response.json()) as {
          error?: string;
          updatedAt?: string;
          prices?: Record<TokenSymbol, Quote>;
        };
        if (stop) return;
        if (!response.ok || !data.prices) {
          setPriceError(data.error || "Live rates are unavailable.");
          return;
        }
        setPriceError(null);
        setUpdatedAt(data.updatedAt ?? null);
        setQuotes(TOKEN_SYMBOLS.map((symbol) => data.prices?.[symbol]).filter((quote): quote is Quote => Boolean(quote)));
      } catch {
        if (!stop) setPriceError("Live rates are unavailable.");
      }
    }
    void load();
    const timer = setInterval(load, 60_000);
    return () => {
      stop = true;
      clearInterval(timer);
    };
  }, []);

  useEffect(() => {
    if (!sale?.id || verdict?.verdict === "RELEASE" || verdict?.terminal) return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    const watch = () => document.visibilityState === "visible";
    async function tick() {
      if (!watch()) return;
      try {
        const response = await fetch("/api/verdict", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            saleId: sale?.id,
          }),
        });
        const data = (await response.json()) as VerdictResponse;
        if (stop) return;
        if (response.ok && data.verdict) {
          setVerdict((previous) => {
            if (previous?.verdict === "RELEASE") return previous;
            if (data.rpcError && previous) return previous;
            return data;
          });
          if (data.verdict === "RELEASE" || data.terminal || Date.now() > (sale?.exp ?? 0)) return;
        }
      } catch {
        if (!stop) setVerdict((previous) => previous);
      }
      if (!stop && watch() && Date.now() <= (sale?.exp ?? 0)) timer = setTimeout(tick, 3_000);
    }
    function onVisible() {
      if (watch()) void tick();
    }
    document.addEventListener("visibilitychange", onVisible);
    if (watch()) void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sale, verdict?.verdict, verdict?.terminal]);

  const quote = quotes?.find((item) => item.symbol === token) ?? null;
  const ngn = Number(ngnText.replace(/,/g, ""));
  const walletOk = Boolean(parseAddress(settings.wallet));
  const priced = useMemo(() => {
    if (!quote?.available || !quote.ngn || !Number.isFinite(ngn) || ngn <= 0) return null;
    try {
      const raw = ngnToTokenRaw(ngn, quote.ngn, settings.bufferPct, quote.decimals);
      return {
        raw,
        amount: formatRaw(raw, quote.decimals),
        street: streetNgnPerToken(quote.ngn, settings.bufferPct),
      };
    } catch {
      return null;
    }
  }, [quote, ngn, settings.bufferPct]);

  function patch(partial: Partial<Settings>) {
    setSettings((current) => ({ ...current, ...partial }));
  }

  async function generate() {
    if (!priced || !walletOk) return;
    setPriceError(null);
    try {
      const response = await fetch("/api/sales", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          vendorWallet: settings.wallet,
          token,
          ngnAmount: ngn,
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
        token?: TokenSymbol;
        streetRate?: number;
        expiresAt?: number;
      };
      if (!response.ok || !data.id || !data.shortPath) {
        setPriceError(data.error || "Could not create the pay link.");
        return;
      }
      const next: ActiveSale = {
        id: data.id,
        reference: data.reference || "",
        vendorWallet: data.vendorWallet || "",
        expectedMint: data.mint || "",
        expectedAmount: data.tokenAmount || "",
        expectedNgn: data.ngnAmount || ngn,
        startedAt: data.startedAt || Date.now(),
        token: data.token || token,
        payUrl: `${window.location.origin}${data.shortPath}`,
        rate: data.streetRate || 0,
        exp: data.expiresAt || Date.now(),
      };
      setSale(next);
      setVerdict(null);
      setCopied(false);
      sessionStorage.setItem(SALE_KEY, JSON.stringify(next));
    } catch {
      setPriceError("Could not create the pay link.");
    }
  }

  const shareText = sale
    ? `Pay ${formatNgn(sale.expectedNgn)} (${formatTokenAmount(sale.expectedAmount)} ${sale.token})`
    : "";

  return (
    <main>
      <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Vendor desk</p>
      <h1 className="mt-1 font-display text-4xl font-semibold tracking-tight">Release or Hold</h1>
      <p className="mt-2 text-sm leading-relaxed text-stone-600">
        Hand over the goods only when the card turns green.
      </p>

      <section className="mt-6 rounded-[28px] border border-line bg-card p-5">
        <div className="flex items-center justify-between gap-3">
          <p className="text-sm text-stone-500">
            {walletOk ? shortAddress(settings.wallet) : "Add your Solana address"}
          </p>
          <button type="button" onClick={() => setSettingsOpen((open) => !open)} className="text-sm underline">
            {settingsOpen ? "Close" : "Settings"}
          </button>
        </div>
        {!walletOk ? (
          <label className="mt-4 block text-sm" htmlFor="vendor-wallet">
            Your Solana address
            <input
              id="vendor-wallet"
              value={settings.wallet}
              onChange={(event) => patch({ wallet: event.target.value.trim() })}
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Wallet that should receive the payment"
              className="mt-2 w-full rounded-2xl border border-line bg-white px-3 py-3 text-base outline-none focus:border-ink"
            />
          </label>
        ) : null}
        {settings.wallet && !walletOk ? (
          <p className="mt-2 text-sm text-clay">That does not look like a Solana address.</p>
        ) : null}
        {settingsOpen ? (
          <div className="mt-4 space-y-4">
            {walletOk ? (
              <label className="block text-sm" htmlFor="vendor-wallet">
                Your Solana address
                <input
                  id="vendor-wallet"
                  value={settings.wallet}
                  onChange={(event) => patch({ wallet: event.target.value.trim() })}
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="Wallet that should receive the payment"
                  className="mt-2 w-full rounded-2xl border border-line bg-white px-3 py-3 text-base outline-none focus:border-ink"
                />
              </label>
            ) : null}
            <label className="block text-sm" htmlFor="buffer">
              Street-rate buffer
              <input
                id="buffer"
                type="number"
                inputMode="decimal"
                min={0}
                max={20}
                step={0.1}
                value={settings.bufferPct}
                onChange={(event) => {
                  const next = event.target.valueAsNumber;
                  if (Number.isFinite(next)) patch({ bufferPct: Math.min(20, Math.max(0, next)) });
                }}
                className="mt-2 w-full rounded-2xl border border-line bg-white px-3 py-3 text-base outline-none focus:border-ink"
              />
            </label>
            <p className="text-xs text-stone-500">Default is 3.5%. The buyer pays this much above the CoinGecko rate.</p>
            <div>
              <p className="text-sm">Tokens you accept</p>
              <div className="mt-2 flex flex-wrap gap-2">
                {TOKEN_SYMBOLS.map((symbol) => {
                  const on = settings.tokens.includes(symbol);
                  return (
                    <button
                      key={symbol}
                      type="button"
                      aria-pressed={on}
                      onClick={() => {
                        const tokens = on
                          ? settings.tokens.filter((item) => item !== symbol)
                          : [...settings.tokens, symbol];
                        if (tokens.length === 0) return;
                        patch({ tokens });
                        if (!tokens.includes(token)) setToken(tokens[0]);
                      }}
                      className={`min-h-10 rounded-full px-3 text-sm ${on ? "bg-ink text-[#f6f1e8]" : "border border-line"}`}
                    >
                      {symbol}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-xs text-stone-500">Saved on this phone only.</p>
          </div>
        ) : null}

        <label className="mt-5 block" htmlFor="ngn-amount">
          <span className="text-sm text-stone-500">Amount due</span>
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-display text-4xl">₦</span>
            <input
              id="ngn-amount"
              inputMode="decimal"
              value={ngnText}
              onChange={(event) => setNgnText(event.target.value.replace(/[^\d.]/g, ""))}
              placeholder="0"
              className="w-full bg-transparent font-display text-5xl outline-none"
            />
          </div>
        </label>

        <div className="mt-4 flex flex-wrap gap-2">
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
          {priceError ? <p>{priceError}</p> : null}
          {!priceError && quote?.available && quote.ngn ? (
            <>
              <p className="flex justify-between gap-3">
                <span>CoinGecko rate</span>
                <span>₦{formatRate(quote.ngn)} / {token}</span>
              </p>
              <p className="mt-1 flex justify-between gap-3">
                <span>Street buffer</span>
                <span>{settings.bufferPct}%</span>
              </p>
              <p className="mt-2 flex justify-between gap-3 text-base font-semibold">
                <span>They pay</span>
                <span>{priced ? `${formatTokenAmount(priced.amount)} ${token}` : "—"}</span>
              </p>
              <Attribution className="mt-3 text-stone-500" />
              {updatedAt ? (
                <p className="mt-1 text-xs text-stone-400">Updated {new Date(updatedAt).toLocaleTimeString()}</p>
              ) : null}
            </>
          ) : null}
          {!priceError && !quote ? <p>Loading the live rate…</p> : null}
        </div>

        <button
          type="button"
          onClick={generate}
          disabled={!ready || !walletOk || !priced}
          className="mt-4 min-h-14 w-full rounded-full bg-ink px-4 text-base font-semibold text-[#f6f1e8] disabled:opacity-40"
        >
          Generate 1-Tap Pay Link
        </button>
      </section>

      {sale ? (
        <section className="mt-5">
          <div className="rounded-[28px] border border-line bg-card p-5">
            <p className="text-sm text-stone-500">Send this link in a chat. The rate stays locked for 10 minutes.</p>
            <input
              readOnly
              value={sale.payUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="mt-3 w-full rounded-2xl border border-line bg-white px-3 py-3 text-sm"
              aria-label="Pay link"
            />
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(sale.payUrl).then(
                    () => setCopied(true),
                    () => setCopied(false),
                  );
                }}
                className="col-span-2 min-h-12 rounded-full bg-ink text-sm font-semibold text-[#f6f1e8]"
              >
                {copied ? "Copied" : "Copy link"}
              </button>
              <a
                href={whatsappShare(sale.payUrl, shareText)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-12 items-center justify-center rounded-full bg-[#1f7a4d] text-sm font-semibold text-white"
              >
                WhatsApp
              </a>
              <a
                href={telegramShare(sale.payUrl, shareText)}
                target="_blank"
                rel="noopener noreferrer"
                className="flex min-h-12 items-center justify-center rounded-full bg-[#2a6fdb] text-sm font-semibold text-white"
              >
                Telegram
              </a>
            </div>
            <button
              type="button"
              onClick={() => {
                setSale(null);
                setVerdict(null);
                sessionStorage.removeItem(SALE_KEY);
              }}
              className="mt-3 text-sm underline"
            >
              New sale
            </button>
          </div>
          <div className="mt-4">
            {verdict?.verdict ? (
              <VerdictCard
                verdict={verdict.verdict}
                reason={verdict.reason}
                warnings={verdict.warnings}
                explorer={verdict.explorer}
                checks={verdict.checks}
                expectation={`${formatTokenAmount(sale.expectedAmount)} ${sale.token} · ${formatNgn(sale.expectedNgn)}`}
                attribution={Boolean(verdict.token || verdict.attribution)}
              />
            ) : (
              <VerdictCard
                verdict="WAIT"
                reason="Watching for the payment."
                expectation={`${formatTokenAmount(sale.expectedAmount)} ${sale.token}`}
              />
            )}
          </div>
        </section>
      ) : null}

      <InspectPanel />
      <p className="mt-6 text-xs text-stone-500">
        {tokenBySymbol(token)?.name} sales stay on this phone until you clear them.
      </p>
    </main>
  );
}
