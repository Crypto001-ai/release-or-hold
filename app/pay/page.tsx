import type { Metadata } from "next";
import { OLD_PAY_MESSAGE } from "@/lib/sale-record";

export const metadata: Metadata = {
  title: "Payment Link · Release or Hold",
  description: "Pay with Solana via Release or Hold",
};

export default function PayPage() {
  return (
    <main className="pt-10">
      <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Payment</p>
      <h1 className="mt-2 font-display text-4xl font-semibold">Link retired</h1>
      <p className="mt-3 text-stone-600">{OLD_PAY_MESSAGE}</p>
    </main>
  );
}
