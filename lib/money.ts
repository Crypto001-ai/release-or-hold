export function ngnToTokenRaw(
  ngn: number,
  ngnPerToken: number,
  bufferPct: number,
  decimals: number,
): bigint {
  if (!Number.isFinite(ngn) || ngn <= 0) {
    throw new Error("Amount must be greater than zero.");
  }
  if (!Number.isFinite(ngnPerToken) || ngnPerToken <= 0) {
    throw new Error("Rate is unavailable.");
  }
  if (!Number.isFinite(bufferPct) || bufferPct < 0 || bufferPct > 20) {
    throw new Error("Buffer must be between 0 and 20.");
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 12) {
    throw new Error("Bad token decimals.");
  }

  const scale = 10 ** decimals;
  const tokens = (ngn * (1 + bufferPct / 100)) / ngnPerToken;
  const scaled = tokens * scale;
  const raw = Math.ceil(scaled - 1e-8);
  if (!Number.isSafeInteger(raw) || raw <= 0) {
    throw new Error("That amount cannot be priced safely.");
  }
  return BigInt(raw);
}

export function streetNgnPerToken(ngnPerToken: number, bufferPct: number): number {
  return ngnPerToken / (1 + bufferPct / 100);
}

export function formatRaw(raw: bigint, decimals: number): string {
  const negative = raw < 0n;
  const value = negative ? -raw : raw;
  const scale = 10n ** BigInt(decimals);
  const whole = value / scale;
  const fraction = value % scale;
  const fractionText = fraction.toString().padStart(decimals, "0").replace(/0+$/, "");
  const text = fractionText.length > 0 ? `${whole.toString()}.${fractionText}` : whole.toString();
  return negative ? `-${text}` : text;
}

export function decimalToRaw(amount: string, decimals: number): bigint | null {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 12) return null;
  const text = amount.trim();
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const [whole, fraction = ""] = text.split(".");
  if (whole.length > 15) return null;
  if (fraction.length > decimals) return null;
  const padded = fraction.padEnd(decimals, "0");
  try {
    const raw = BigInt(whole) * 10n ** BigInt(decimals) + BigInt(padded || "0");
    return raw > 0n ? raw : null;
  } catch {
    return null;
  }
}

export function formatNgn(value: number): string {
  if (!Number.isFinite(value)) return "₦—";
  return `₦${value.toLocaleString("en-NG", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatRate(rate: number): string {
  if (!Number.isFinite(rate) || rate <= 0) return "—";
  if (rate >= 100) {
    return rate.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (rate >= 1) {
    return rate.toLocaleString("en-NG", { minimumFractionDigits: 2, maximumFractionDigits: 4 });
  }
  return rate.toLocaleString("en-NG", { maximumFractionDigits: 8 });
}

export function formatRateParam(rate: number): string {
  if (rate >= 100) return rate.toFixed(4);
  if (rate >= 1) return rate.toFixed(6);
  return rate.toPrecision(8);
}

export function formatTokenAmount(amount: string): string {
  const [whole, fraction] = amount.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction ? `${grouped}.${fraction}` : grouped;
}

export function formatUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "unknown";
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `$${(value / 1_000_000_000).toFixed(1)} billion`;
  if (abs >= 1_000_000) return `$${(value / 1_000_000).toFixed(1)} million`;
  if (abs >= 1_000) return `$${(value / 1_000).toFixed(1)} thousand`;
  return `$${value.toFixed(0)}`;
}

export function uiAtLeast(raw: bigint, decimals: number, minUi: number): boolean {
  if (raw <= 0n || minUi <= 0) return false;
  const scale = 10n ** BigInt(decimals);
  const threshold = BigInt(Math.round(minUi * 1000));
  return raw * 1000n >= scale * threshold;
}
