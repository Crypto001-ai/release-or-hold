export class MissingSecretsError extends Error {
  readonly missing: string[];

  constructor(missing: string[]) {
    super(`Missing ${missing.join(", ")}.`);
    this.name = "MissingSecretsError";
    this.missing = missing;
  }
}

export type SecretEnv = {
  COINGECKO_API_KEY?: string;
  COINGECKO_API_BASE_URL?: string;
  SOLANA_RPC_URL?: string;
};

export type ConfigStatus = {
  coingeckoApiKey: boolean;
  coingeckoApiBaseUrl: boolean;
  solanaRpcUrl: boolean;
  coingeckoHost: string | null;
  solanaRpcHost: string | null;
  missing: string[];
};

const SECRET_NAMES = ["COINGECKO_API_KEY", "COINGECKO_API_BASE_URL", "SOLANA_RPC_URL"] as const;

export function safeHostname(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  try {
    return new URL(value).hostname;
  } catch {
    return null;
  }
}

export function describeConfig(env: SecretEnv): ConfigStatus {
  const key = env.COINGECKO_API_KEY?.trim() ?? "";
  const base = env.COINGECKO_API_BASE_URL?.trim() ?? "";
  const rpc = env.SOLANA_RPC_URL?.trim() ?? "";
  const missing = SECRET_NAMES.filter((name) => {
    const value = env[name]?.trim() ?? "";
    return value.length === 0;
  });
  return {
    coingeckoApiKey: key.length > 0,
    coingeckoApiBaseUrl: base.length > 0,
    solanaRpcUrl: rpc.length > 0,
    coingeckoHost: safeHostname(base),
    solanaRpcHost: safeHostname(rpc),
    missing: [...missing],
  };
}

export function serverConfigStatus(): ConfigStatus {
  return describeConfig({
    COINGECKO_API_KEY: process.env.COINGECKO_API_KEY,
    COINGECKO_API_BASE_URL: process.env.COINGECKO_API_BASE_URL,
    SOLANA_RPC_URL: process.env.SOLANA_RPC_URL,
  });
}

/** Public health only. No secret names, hosts, or values. */
export function publicReadiness(env: SecretEnv): { ok: boolean } {
  const status = describeConfig(env);
  if (status.missing.length > 0) return { ok: false };
  try {
    const gecko = new URL(env.COINGECKO_API_BASE_URL?.trim() ?? "");
    const rpc = new URL(env.SOLANA_RPC_URL?.trim() ?? "");
    const ok =
      gecko.protocol === "https:" &&
      rpc.protocol === "https:" &&
      gecko.hostname.toLowerCase().endsWith("coingecko.com");
    return { ok };
  } catch {
    return { ok: false };
  }
}

export function serverReadiness(): { ok: boolean } {
  return publicReadiness({
    COINGECKO_API_KEY: process.env.COINGECKO_API_KEY,
    COINGECKO_API_BASE_URL: process.env.COINGECKO_API_BASE_URL,
    SOLANA_RPC_URL: process.env.SOLANA_RPC_URL,
  });
}

export function isConfigurationError(error: unknown): boolean {
  if (error instanceof MissingSecretsError) return true;
  return error instanceof Error && (error.message.startsWith("COINGECKO_API_") || error.message.startsWith("SOLANA_RPC_URL"));
}

function httpsUrl(raw: string, name: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${name} is not a usable https address.`);
  }
  if (url.protocol !== "https:") throw new Error(`${name} is not a usable https address.`);
  return url;
}

export function readCoingeckoConfig(): { baseUrl: string; apiKey: string } {
  const status = serverConfigStatus();
  const missing = status.missing.filter((name) => name === "COINGECKO_API_KEY" || name === "COINGECKO_API_BASE_URL");
  if (missing.length > 0) throw new MissingSecretsError(missing);
  const apiKey = process.env.COINGECKO_API_KEY?.trim() ?? "";
  const baseRaw = process.env.COINGECKO_API_BASE_URL?.trim() ?? "";
  const url = httpsUrl(baseRaw, "COINGECKO_API_BASE_URL");
  if (!url.hostname.toLowerCase().endsWith("coingecko.com")) {
    throw new Error("COINGECKO_API_BASE_URL is not a CoinGecko host.");
  }
  return { baseUrl: baseRaw.replace(/\/$/, ""), apiKey };
}

export function readSolanaRpcUrl(): string {
  const raw = process.env.SOLANA_RPC_URL?.trim() ?? "";
  if (!raw) throw new MissingSecretsError(["SOLANA_RPC_URL"]);
  httpsUrl(raw, "SOLANA_RPC_URL");
  return raw;
}

export function requireServerSecrets(): void {
  const missing = serverConfigStatus().missing;
  if (missing.length > 0) throw new MissingSecretsError(missing);
  readCoingeckoConfig();
  readSolanaRpcUrl();
}

export function coingeckoRequestHeaders(apiKey: string): Record<string, string> {
  return {
    accept: "application/json",
    "x-cg-pro-api-key": apiKey,
  };
}

export function coingeckoEndpoint(baseUrl: string, path: string): string {
  return `${baseUrl.replace(/\/$/, "")}${path.startsWith("/") ? path : `/${path}`}`;
}
