"use client";

import "@/lib/browser-buffer";

import { useEffect, useLayoutEffect, useState } from "react";
import { WalletProvider, useWallet } from "@solana/wallet-adapter-react";
import { PhantomWalletAdapter } from "@solana/wallet-adapter-phantom";
import { SolflareWalletAdapter } from "@solana/wallet-adapter-solflare";
import {
  SolanaMobileWalletAdapter,
  SolanaMobileWalletAdapterWalletName,
  createDefaultAddressSelector,
  createDefaultAuthorizationResultCache,
  createDefaultWalletNotFoundHandler,
} from "@solana-mobile/wallet-adapter-mobile";
import { WalletAdapterNetwork, type Adapter, type WalletName } from "@solana/wallet-adapter-base";
import { ComputeBudgetProgram, PublicKey, SystemProgram, Transaction } from "@solana/web3.js";
import {
  createAssociatedTokenAccountInstruction,
  createTransferCheckedInstruction,
  getAssociatedTokenAddress,
} from "@solana/spl-token";
import { Attribution } from "@/components/Attribution";
import { RecipientAddress } from "@/components/RecipientAddress";
import { IN_APP_TIP } from "@/lib/copy";
import { phantomLink, solflareLink } from "@/lib/links";
import { formatNgn, formatRate, formatTokenAmount } from "@/lib/money";
import { attachReference } from "@/lib/reference";
import { type SaleLink } from "@/lib/sale-link";
import { tokenBySymbol } from "@/lib/tokens";
import { readWalletShell, type WalletShell } from "@/lib/wallet-shell";

const CONNECT_OPTIONS: { name: WalletName; label: string; shell: WalletShell | null }[] = [
  { name: "Phantom" as WalletName, label: "Connect Phantom", shell: "phantom" },
  { name: "Solflare" as WalletName, label: "Connect Solflare", shell: "solflare" },
  { name: SolanaMobileWalletAdapterWalletName, label: "Connect Mobile Wallet Adapter", shell: null },
];

function shortWallet(address: string): string {
  return address.length > 10 ? `${address.slice(0, 4)}…${address.slice(-4)}` : address;
}

export { shortWallet };

type Progress = "idle" | "sending" | "confirming" | "finalized" | "error";

function plainError(error: unknown): string {
  const message = error instanceof Error ? error.message : "";
  if (message === "NO_TOKEN") return "Your wallet does not hold this token yet.";
  if (message === "WALLET_SIGN") return "This wallet cannot approve the payment here. Open the link in Phantom or Solflare.";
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
      <div className="mt-4">
        <RecipientAddress address={sale.to} />
      </div>
      <h1 className="mt-6 font-display text-5xl leading-none">{formatNgn(sale.ngn)}</h1>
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

function WalletLinks({ links }: { links: { phantom: string; solflare: string } | null }) {
  return (
    <>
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
    </>
  );
}

function PayActions({
  sale,
  expired,
  links,
  walletShell,
}: {
  sale: SaleLink;
  expired: boolean;
  links: { phantom: string; solflare: string } | null;
  walletShell: WalletShell | null;
}) {
  const { wallet, select, connect, connected, connecting, publicKey, disconnect, signTransaction } = useWallet();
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
        const prepared = await fetch("/api/solana/prepare", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ payer: payer.toBase58(), vendor: vendor.toBase58(), mint: token.mint }),
        });
        const prepBody = (await prepared.json()) as {
          sourceExists?: boolean;
          destinationExists?: boolean;
          error?: string;
        };
        if (!prepared.ok) throw new Error(prepBody.error || "Solana could not be reached.");
        if (!prepBody.sourceExists) throw new Error("NO_TOKEN");
        const source = await getAssociatedTokenAddress(mint, payer, true);
        const destination = await getAssociatedTokenAddress(mint, vendor, true);
        if (!prepBody.destinationExists) {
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

      const blockResponse = await fetch("/api/solana/blockhash");
      const block = (await blockResponse.json()) as {
        blockhash?: string;
        lastValidBlockHeight?: number;
        error?: string;
      };
      if (!blockResponse.ok || !block.blockhash || block.lastValidBlockHeight == null) {
        throw new Error(block.error || "Solana could not be reached.");
      }
      tx.recentBlockhash = block.blockhash;
      tx.lastValidBlockHeight = block.lastValidBlockHeight;
      tx.feePayer = payer;
      if (!signTransaction) throw new Error("WALLET_SIGN");
      const signed = await signTransaction(tx);
      const sentResponse = await fetch("/api/solana/send", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          saleId: sale.id,
          transaction: Buffer.from(signed.serialize()).toString("base64"),
        }),
      });
      const sentBody = (await sentResponse.json()) as { signature?: string; error?: string };
      if (!sentResponse.ok || !sentBody.signature) throw new Error(sentBody.error || "The payment did not reach Solana.");
      setSignature(sentBody.signature);
      setProgress("confirming");
    } catch (reason) {
      setProgress("error");
      setError(plainError(reason));
    }
  }

  const connectOptions = CONNECT_OPTIONS.filter((option) => walletShell == null || option.shell === walletShell);
  const amountLabel = `${formatTokenAmount(sale.amt)} ${sale.token}`;

  function choose(name: WalletName) {
    setError(null);
    setChoice(name);
    select(name);
  }

  return (
    <div className="mt-4 grid gap-2" data-pay-flow={connected && publicKey ? "connected" : walletShell ?? "external"}>
      {connected && publicKey ? (
        <>
          <p className="text-center text-2xl font-semibold">{amountLabel}</p>
          <p className="text-center text-stone-600">{formatNgn(sale.ngn)}</p>
          <p className="mt-2 text-center text-sm text-stone-500">Connected wallet</p>
          <p className="text-center text-base font-medium tracking-wide">{shortWallet(publicKey.toBase58())}</p>
          {expired ? (
            <p className="mt-2 text-sm text-clay">Ask the seller for a new link. This rate lock has ended.</p>
          ) : (
            <button
              type="button"
              onClick={() => void pay()}
              disabled={progress === "sending" || progress === "confirming" || progress === "finalized"}
              className="mt-2 min-h-16 w-full rounded-full bg-ink text-lg font-semibold text-[#f6f1e8] disabled:opacity-40"
            >
              {progress === "sending" ? "Approve in your wallet…" : `Pay ${amountLabel}`}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              setChoice(null);
              void disconnect();
            }}
            className="mt-1 text-sm text-stone-500 underline"
          >
            Change wallet
          </button>
        </>
      ) : (
        <>
          {walletShell == null ? <WalletLinks links={links} /> : null}
          {connectOptions.map((option) => (
            <button
              key={option.label}
              type="button"
              onClick={() => choose(option.name)}
              className={
                walletShell
                  ? "min-h-16 w-full rounded-full bg-ink text-lg font-semibold text-[#f6f1e8]"
                  : "min-h-12 w-full rounded-full border border-line text-sm"
              }
            >
              {option.label}
            </button>
          ))}
          {expired ? <p className="text-sm text-clay">Ask the seller for a new link. This rate lock has ended.</p> : null}
        </>
      )}
      {progress === "confirming" ? <p className="mt-2 text-lg">⏳ Confirming…</p> : null}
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
    </div>
  );
}

export function PayExperience({ inAppHint, sale }: { inAppHint: boolean; sale: SaleLink }) {
  const [links, setLinks] = useState<{ phantom: string; solflare: string } | null>(null);
  const [adapters, setAdapters] = useState<Adapter[] | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [inApp, setInApp] = useState(inAppHint);
  const [walletShell, setWalletShell] = useState<WalletShell | null>(null);

  useLayoutEffect(() => {
    const current = window.location.href;
    const origin = window.location.origin;
    setLinks({ phantom: phantomLink(current, origin), solflare: solflareLink(current, origin) });
    setWalletShell(readWalletShell());
    setAdapters([
      new PhantomWalletAdapter(),
      new SolflareWalletAdapter(),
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
    ]);
    setInApp(inAppHint || Boolean((window as Window & { TelegramWebviewProxy?: unknown }).TelegramWebviewProxy));
  }, [inAppHint]);

  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  const expired = now != null && now > sale.exp;
  const body = (
    <>
      <Receipt sale={sale} now={now} />
      {adapters ? (
        <WalletProvider wallets={adapters} autoConnect>
          <PayActions sale={sale} expired={expired} links={links} walletShell={walletShell} />
        </WalletProvider>
      ) : (
        <div className="mt-4 grid gap-2">
          <WalletLinks links={links} />
        </div>
      )}
      {inApp && walletShell == null ? (
        <p className="mt-4 text-sm leading-relaxed text-stone-600">{IN_APP_TIP}</p>
      ) : null}
      <p className="mt-4 text-xs leading-relaxed text-stone-500">
        You approve the payment in your wallet. This page never asks for a seed phrase.
      </p>
    </>
  );

  return <main>{body}</main>;
}
