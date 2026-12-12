"use client";

import "@/lib/browser-buffer";

import { useEffect, useLayoutEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ConnectionProvider, WalletProvider, useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import {
  SolanaMobileWalletAdapter,
  createDefaultAddressSelector,
  createDefaultAuthorizationResultCache,
  createDefaultWalletNotFoundHandler,
} from "@solana-mobile/wallet-adapter-mobile";
import {
  WalletAdapterNetwork,
  WalletReadyState,
  type Adapter,
  type WalletName,
} from "@solana/wallet-adapter-base";
import { ComputeBudgetProgram, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import { Attribution } from "@/components/Attribution";
import { IN_APP_TIP, PUBLIC_SOLANA_RPC } from "@/lib/copy";
import { phantomLink, solflareLink } from "@/lib/links";
import { formatNgn, formatRate, formatTokenAmount } from "@/lib/money";
import { attachReference } from "@/lib/reference";
import { parseSaleLink, type SaleLink } from "@/lib/sale-link";
import { tokenBySymbol } from "@/lib/tokens";

type Progress = "idle" | "sending" | "confirming" | "finalized" | "error";

function plainError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message === "NO_TOKEN") return "Your wallet does not hold this token yet.";
  if (/user rejected|user denied|cancelled|canceled/i.test(message)) {
    return "You closed the approval. Nothing was sent.";
  }
  if (/insufficient|0x1/i.test(message)) {
    return "Your wallet does not have enough of this token for the payment and the network fee.";
  }
  if (/blockhash|failed to fetch|network|timeout/i.test(message)) {
    return "Solana could not be reached from this browser. Open the link in Phantom or Solflare and try again.";
  }
  return "The payment did not go through. You can try again.";
}

function Receipt({ sale, now }: { sale: SaleLink; now: number | null }) {
  const remaining = now == null ? null : sale.exp - now;
  const expired = remaining != null && remaining <= 0;
  const seconds = remaining == null ? 0 : Math.max(0, Math.ceil(remaining / 1000));
  const clock = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  return (
    <section className="rounded-[28px] border border-line bg-card px-5 py-6">
      <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Payment</p>
      <h1 className="mt-2 font-display text-3xl font-semibold">{sale.label}</h1>
      <p className="mt-6 font-display text-5xl leading-none">{formatNgn(sale.ngn)}</p>
      <p className="mt-2 text-lg">
        {formatTokenAmount(sale.amt)} {sale.token}
      </p>
      <div className="mt-6 border-t border-line pt-4 text-sm">
        <p className="flex justify-between gap-3">
          <span>Locked rate</span>
          <span>
            ₦{formatRate(sale.rate)} / {sale.token}
          </span>
        </p>
        <p className="mt-1 text-stone-500">Includes the seller&apos;s street buffer.</p>
        <p className={`mt-3 text-base font-semibold ${expired ? "text-clay" : ""}`}>
          {now == null ? "Checking the rate lock…" : expired ? "Rate lock ended" : `${clock} left`}
        </p>
      </div>
      <Attribution className="mt-5 text-stone-500" />
    </section>
  );
}

function WalletLinks({
  links,
}: {
  links: { phantom: string; solflare: string } | null;
}) {
  return (
    <div className="mt-3 grid gap-2">
      <a
        href={links?.phantom || "#"}
        onClick={(event) => {
          if (!links) event.preventDefault();
        }}
        className="flex min-h-14 items-center justify-center rounded-full border border-ink bg-white text-base font-semibold"
      >
        Open in Phantom
      </a>
      <a
        href={links?.solflare || "#"}
        onClick={(event) => {
          if (!links) event.preventDefault();
        }}
        className="flex min-h-14 items-center justify-center rounded-full border border-ink bg-white text-base font-semibold"
      >
        Open in Solflare
      </a>
    </div>
  );
}

function PayActions({
  sale,
  expired,
  links,
}: {
  sale: SaleLink;
  expired: boolean;
  links: { phantom: string; solflare: string } | null;
}) {
  const { connection } = useConnection();
  const { wallets, wallet, select, connect, connected, connecting, publicKey, disconnect, sendTransaction } =
    useWallet();
  const [choice, setChoice] = useState<string | null>(null);
  const [progress, setProgress] = useState<Progress>("idle");
  const [error, setError] = useState<string | null>(null);
  const [signature, setSignature] = useState<string | null>(null);
  const token = tokenBySymbol(sale.token);

  useEffect(() => {
    if (!choice || !wallet || wallet.adapter.name !== choice || connected || connecting) return;
    connect().catch((reason: unknown) => {
      setChoice(null);
      setError(plainError(reason));
    });
  }, [choice, wallet, connected, connecting, connect]);

  useEffect(() => {
    if (!signature || progress === "finalized" || progress === "error") return;
    let stop = false;
    let timer: ReturnType<typeof setTimeout>;
    async function tick() {
      try {
        const response = await fetch(`/api/solana/status?signature=${signature}`);
        const data = (await response.json()) as { confirmation?: string; err?: boolean };
        if (stop) return;
        if (data.err) {
          setProgress("error");
          setError("The payment failed on Solana. Nothing was received. Try again.");
          return;
        }
        if (data.confirmation === "finalized") {
          setProgress("finalized");
          return;
        }
        setProgress("confirming");
      } catch {
        if (!stop) setProgress("confirming");
      }
      if (!stop) timer = setTimeout(tick, 2_000);
    }
    void tick();
    return () => {
      stop = true;
      clearTimeout(timer);
    };
  }, [signature, progress]);

  async function pay() {
    if (!publicKey || !token || expired) return;
    setError(null);
    setProgress("sending");
    try {
      const payer = publicKey;
      const vendor = new PublicKey(sale.to);
      const reference = new PublicKey(sale.ref);
      const tx = new Transaction();
      tx.feePayer = payer;
      tx.add(ComputeBudgetProgram.setComputeUnitLimit({ units: 200_000 }));
      tx.add(ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 10_000 }));

      if (token.native) {
        if (!Number.isSafeInteger(Number(sale.raw))) throw new Error("Amount is too large.");
        const transfer = SystemProgram.transfer({
          fromPubkey: payer,
          toPubkey: vendor,
          lamports: Number(sale.raw),
        });
        tx.add(attachReference(transfer, reference));
      } else {
        const mint = new PublicKey(token.mint);
        const source = await getAssociatedTokenAddress(mint, payer, true);
        const destination = await getAssociatedTokenAddress(mint, vendor, true);
        const [sourceInfo, destinationInfo] = await Promise.all([
          connection.getAccountInfo(source),
          connection.getAccountInfo(destination),
        ]);
        if (!sourceInfo) throw new Error("NO_TOKEN");
        if (!destinationInfo) {
          tx.add(createAssociatedTokenAccountInstruction(payer, destination, vendor, mint));
        }
        const transfer = createTransferCheckedInstruction(
          source,
          mint,
          destination,
          payer,
          sale.raw,
          token.decimals,
        );
        tx.add(attachReference(transfer, reference));
      }

      const latest = await connection.getLatestBlockhash("confirmed");
      tx.recentBlockhash = latest.blockhash;
      tx.lastValidBlockHeight = latest.lastValidBlockHeight;
      const sent = await sendTransaction(tx, connection, {
        skipPreflight: false,
        preflightCommitment: "confirmed",
        maxRetries: 3,
      });
      setSignature(sent);
      setProgress("confirming");
    } catch (reason) {
      setProgress("error");
      setError(plainError(reason));
    }
  }

  return (
    <>
      {connected && publicKey ? (
        <button
          type="button"
          onClick={() => void pay()}
          disabled={expired || progress === "sending" || progress === "confirming" || progress === "finalized"}
          className="mt-4 min-h-16 w-full rounded-full bg-ink text-lg font-semibold text-[#f6f1e8] disabled:opacity-40"
        >
          Pay {formatTokenAmount(sale.amt)} {sale.token}
        </button>
      ) : null}
      <WalletLinks links={links} />
      {!connected ? (
        <div className="mt-3 grid gap-2">
          {wallets
            .filter(
              (entry) =>
                entry.readyState === WalletReadyState.Installed || entry.readyState === WalletReadyState.Loadable,
            )
            .map((entry) => (
              <button
                key={entry.adapter.name}
                type="button"
                onClick={() => {
                  setError(null);
                  setChoice(entry.adapter.name);
                  select(entry.adapter.name as WalletName);
                }}
                className="min-h-12 rounded-full border border-line text-sm"
              >
                Connect {entry.adapter.name}
              </button>
            ))}
        </div>
      ) : (
        <button type="button" onClick={() => void disconnect()} className="mt-3 text-sm text-stone-500 underline">
          Disconnect {publicKey?.toBase58().slice(0, 4)}…
        </button>
      )}
      {progress === "confirming" ? <p className="mt-4 text-lg">⏳ Confirming…</p> : null}
      {progress === "finalized" ? (
        <p className="mt-4 text-lg">✅ Finalized. The vendor can release the goods once their screen turns green.</p>
      ) : null}
      {signature ? (
        <a
          href={`https://explorer.solana.com/tx/${signature}`}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-2 inline-block text-sm underline"
        >
          View the payment
        </a>
      ) : null}
      {error ? <p className="mt-3 text-sm text-clay">{error}</p> : null}
    </>
  );
}

export function PayExperience({ inAppHint }: { inAppHint: boolean }) {
  const params = useSearchParams();
  const parsed = useMemo(() => parseSaleLink(params), [params]);
  const [links, setLinks] = useState<{ phantom: string; solflare: string } | null>(null);
  const [adapters, setAdapters] = useState<Adapter[] | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [inApp, setInApp] = useState(inAppHint);

  useLayoutEffect(() => {
    const current = window.location.href;
    const origin = window.location.origin;
    setLinks({ phantom: phantomLink(current, origin), solflare: solflareLink(current, origin) });
    const next: Adapter[] = [new PhantomWalletAdapter(), new SolflareWalletAdapter()];
    if (/Android/i.test(navigator.userAgent)) {
      next.push(
        new SolanaMobileWalletAdapter({
          addressSelector: createDefaultAddressSelector(),
          appIdentity: {
            name: "Release or Hold",
            uri: origin,
            icon: `${origin}/icon`,
          },
          authorizationResultCache: createDefaultAuthorizationResultCache(),
          cluster: WalletAdapterNetwork.Mainnet,
          onWalletNotFound: createDefaultWalletNotFoundHandler(),
        }),
      );
    }
    setAdapters(next);
    setInApp(inAppHint || Boolean((window as Window & { TelegramWebviewProxy?: unknown }).TelegramWebviewProxy));
  }, [inAppHint]);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if ("error" in parsed) {
    return (
      <main className="pt-6">
        <h1 className="font-display text-4xl font-semibold">Pay link needs a fix</h1>
        <p className="mt-3 text-stone-600">{parsed.error}</p>
      </main>
    );
  }

  const sale = parsed.sale;
  const expired = now != null && now > sale.exp;
  const body = (
    <>
      <Receipt sale={sale} now={now} />
      {expired ? (
        <p className="mt-4 text-sm text-clay">Ask the seller for a new link. This rate lock has ended.</p>
      ) : null}
      {adapters ? (
        <ConnectionProvider endpoint={PUBLIC_SOLANA_RPC}>
          <WalletProvider wallets={adapters} autoConnect>
            <PayActions sale={sale} expired={expired} links={links} />
          </WalletProvider>
        </ConnectionProvider>
      ) : (
        <WalletLinks links={links} />
      )}
      {inApp ? <p className="mt-4 text-sm leading-relaxed text-stone-600">{IN_APP_TIP}</p> : null}
      <p className="mt-4 text-xs leading-relaxed text-stone-500">
        You approve the payment in your wallet. This page never asks for a seed phrase.
      </p>
    </>
  );

  return <main>{body}</main>;
}
