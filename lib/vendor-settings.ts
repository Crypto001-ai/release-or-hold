import { TOKEN_SYMBOLS, type TokenSymbol } from "./tokens";

export const SETTINGS_KEY = "roh.settings.v1";
export const SALE_KEY = "roh.sale.v1";

export type VendorSettings = {
  wallet: string;
  bufferPct: number;
  tokens: TokenSymbol[];
};

export const DEFAULT_SETTINGS: VendorSettings = {
  wallet: "",
  bufferPct: 3.5,
  tokens: [...TOKEN_SYMBOLS],
};

export function loadVendorSettings(): VendorSettings {
  if (typeof window === "undefined") return DEFAULT_SETTINGS;
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return DEFAULT_SETTINGS;
    const parsed = JSON.parse(raw) as Partial<VendorSettings>;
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

export function saveVendorSettings(settings: VendorSettings) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
}
