import { decimalToRaw } from "./money";
import { tokenBySymbol, type TokenSymbol } from "./tokens";
import { parseAddress } from "./keys";

export type SaleLink = {
  to: string;
  ngn: number;
  token: TokenSymbol;
  amt: string;
  raw: bigint;
  mint: string;
  ref: string;
  rate: number;
  exp: number;
  label: string;
};

function first(value: string | null): string {
  return value?.trim() ?? "";
}

export function cleanLabel(value: string): string {
  const text = value.replace(/[\u0000-\u001f\u007f<>]/g, "").trim().slice(0, 48);
  return text || "Payment";
}

export function parseSaleLink(params: { get(name: string): string | null }): { sale: SaleLink } | { error: string } {
  const token = tokenBySymbol(first(params.get("token")).toUpperCase());
  const to = parseAddress(first(params.get("to")));
  const ref = parseAddress(first(params.get("ref")));
  const mint = first(params.get("mint"));
  const amt = first(params.get("amt"));
  const ngn = Number(first(params.get("ngn")));
  const rate = Number(first(params.get("rate")));
  const exp = Number(first(params.get("exp")));

  if (!token || !to || !ref || to.equals(ref) || mint !== token.mint) {
    return { error: "This pay link is incomplete or does not use an accepted token." };
  }
  const raw = decimalToRaw(amt, token.decimals);
  if (!raw || !Number.isFinite(ngn) || ngn <= 0 || !Number.isFinite(rate) || rate <= 0 || !Number.isFinite(exp)) {
    return { error: "This pay link is missing the amount or the locked rate." };
  }
  return {
    sale: {
      to: to.toBase58(),
      ngn,
      token: token.symbol,
      amt,
      raw,
      mint,
      ref: ref.toBase58(),
      rate,
      exp,
      label: cleanLabel(first(params.get("label"))),
    },
  };
}
