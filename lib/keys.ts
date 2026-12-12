import bs58 from "bs58";
import { PublicKey } from "@solana/web3.js";

export function parseAddress(value: string): PublicKey | null {
  const text = value.trim();
  try {
    return new PublicKey(text);
  } catch {
    return null;
  }
}

export function parseSignature(value: string): string | null {
  const text = value.trim();
  try {
    const bytes = bs58.decode(text);
    return bytes.length === 64 ? text : null;
  } catch {
    return null;
  }
}

export function extractCandidate(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "http:" && url.protocol !== "https:") return "";
    const parts = url.pathname.split("/").filter(Boolean);
    return parts[parts.length - 1] ?? "";
  } catch {
    return trimmed.split(/\s+/)[0] ?? "";
  }
}

export type Candidate =
  | { type: "address"; value: string }
  | { type: "signature"; value: string };

export function classifyCandidate(input: string): Candidate | null {
  const value = extractCandidate(input);
  if (!value || value.length > 200) return null;
  if (parseAddress(value)) return { type: "address", value };
  if (parseSignature(value)) return { type: "signature", value };
  return null;
}
