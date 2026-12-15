import { RecipientAddress } from "@/components/RecipientAddress";
import { formatNgn, formatTokenAmount } from "@/lib/money";

export function PayState({
  kind,
  wallet,
  ngn,
  amount,
  token,
}: {
  kind: "missing" | "expired" | "paid";
  wallet?: string;
  ngn?: number;
  amount?: string;
  token?: string;
}) {
  const title =
    kind === "missing"
      ? "Payment link not found"
      : kind === "expired"
        ? "This payment link has expired"
        : "This payment has already been completed";
  const body =
    kind === "missing"
      ? "Check the link with the seller and ask them to send it again."
      : kind === "expired"
        ? "Ask the seller for a new link."
        : "The seller has already been paid. There is nothing left to send.";
  return (
    <main className="pt-8">
      <section className="rounded-[28px] border border-line bg-card px-5 py-6">
        <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Payment</p>
        <h1 className="mt-2 font-display text-4xl font-semibold">{title}</h1>
        {wallet ? (
          <div className="mt-4">
            <RecipientAddress address={wallet} />
          </div>
        ) : null}
        {ngn != null && amount && token ? (
          <p className="mt-4 text-stone-600">
            {formatNgn(ngn)} · {formatTokenAmount(amount)} {token}
          </p>
        ) : null}
        <p className="mt-4 text-stone-600">{body}</p>
        {kind === "paid" ? <p className="mt-4 text-sm font-semibold text-moss">Paid</p> : null}
      </section>
    </main>
  );
}
