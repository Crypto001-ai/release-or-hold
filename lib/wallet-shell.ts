export type WalletShell = "phantom" | "solflare";

export function isMobileUserAgent(userAgent: string): boolean {
  return /Android|iPhone|iPad|iPod/i.test(userAgent);
}

/**
 * A wallet in-app browser is a mobile webview. Desktop Chrome with a wallet
 * extension injects the same provider objects, so injection alone is not enough.
 */
export function detectWalletShell(input: {
  userAgent: string;
  phantomInjected: boolean;
  solflareInjected: boolean;
}): WalletShell | null {
  if (!isMobileUserAgent(input.userAgent)) return null;

  const phantomUa = /Phantom/i.test(input.userAgent);
  const solflareUa = /Solflare/i.test(input.userAgent);
  if (phantomUa && !solflareUa) return "phantom";
  if (solflareUa && !phantomUa) return "solflare";
  if (input.phantomInjected && !input.solflareInjected) return "phantom";
  if (input.solflareInjected && !input.phantomInjected) return "solflare";
  return null;
}

export function readWalletShell(): WalletShell | null {
  if (typeof window === "undefined") return null;
  const browser = window as Window & {
    phantom?: { solana?: { isPhantom?: boolean } };
    solana?: { isPhantom?: boolean };
    solflare?: { isSolflare?: boolean };
  };
  return detectWalletShell({
    userAgent: navigator.userAgent || "",
    phantomInjected: Boolean(browser.phantom?.solana?.isPhantom || browser.solana?.isPhantom),
    solflareInjected: Boolean(browser.solflare?.isSolflare),
  });
}
