import { Attribution } from "@/components/Attribution";
import type { Check, VerdictCode } from "@/lib/types";

const THEME: Record<VerdictCode, { card: string; kicker: string; title: string; mark: string }> = {
  RELEASE: {
    card: "bg-moss text-white",
    kicker: "PAID",
    title: "RELEASE GOODS",
    mark: "✅",
  },
  WAIT: {
    card: "bg-amber text-[#1d1608]",
    kicker: "WAIT",
    title: "NOT FINAL YET",
    mark: "⏳",
  },
  HOLD: {
    card: "bg-clay text-white",
    kicker: "HOLD",
    title: "DO NOT RELEASE",
    mark: "🛑",
  },
};

const STATE_WORD = { pass: "Yes", fail: "No", wait: "Not yet", skip: "—" } as const;

export function VerdictCard({
  verdict,
  reason,
  warnings = [],
  explorer,
  checks = [],
  expectation,
  attribution = false,
}: {
  verdict: VerdictCode;
  reason: string;
  warnings?: string[];
  explorer?: string | null;
  checks?: Check[];
  expectation?: string;
  attribution?: boolean;
}) {
  const theme = THEME[verdict];
  return (
    <section className={`rounded-[28px] px-5 py-7 ${theme.card}`} role="status" aria-live="polite">
      <p className="text-4xl" aria-hidden>
        {theme.mark}
      </p>
      <p className="mt-4 text-sm font-semibold tracking-[0.16em]">{theme.kicker}</p>
      <h2 className="mt-1 font-display text-4xl font-semibold leading-none">{theme.title}</h2>
      {expectation ? <p className="mt-4 text-sm opacity-80">{expectation}</p> : null}
      <p className="mt-4 text-lg leading-snug">{reason}</p>
      {warnings.map((warning) => (
        <p key={warning} className="mt-3 text-sm">
          {warning}
        </p>
      ))}
      {checks.length > 0 ? (
        <dl className="mt-5 space-y-1 text-sm">
          {checks.map((check) => (
            <div key={check.label} className="flex justify-between gap-4">
              <dt>{check.label}</dt>
              <dd>{STATE_WORD[check.state]}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {explorer ? (
        <a href={explorer} target="_blank" rel="noopener noreferrer" className="mt-5 inline-block text-sm underline">
          View the payment
        </a>
      ) : null}
      {attribution ? <Attribution className="mt-5 opacity-80" /> : null}
    </section>
  );
}
