"use client";

import { useState } from "react";
import { RECIPIENT_NOTE } from "@/lib/copy";

export function RecipientAddress({ address }: { address: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(address);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div>
      <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Recipient address</p>
      <p className="mt-2 break-all font-mono text-sm leading-relaxed">{address}</p>
      <button type="button" onClick={() => void copy()} className="mt-2 min-h-11 text-sm underline">
        {copied ? "Copied" : "Copy"}
      </button>
      <p className="mt-2 text-sm text-stone-600">{RECIPIENT_NOTE}</p>
    </div>
  );
}
