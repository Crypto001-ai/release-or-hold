/** Public address of this app, accepted when the request is forwarded. */
const KNOWN_APP_ORIGINS = ["https://release-or-hold.apps.grok.bot"];

type HeadersLike = { get(name: string): string | null };
type RequestLike = {
  url: string;
  headers: HeadersLike;
  nextUrl?: { origin?: string };
};

function first(value: string | null): string {
  return value?.split(",")[0]?.trim() ?? "";
}

function originOf(value: string | null | undefined): string | null {
  if (!value || value === "null") return null;
  try {
    return new URL(value).origin.toLowerCase();
  } catch {
    return null;
  }
}

function appOrigins(request: RequestLike): Set<string> {
  const origins = new Set<string>();
  const add = (value: string | null | undefined) => {
    const origin = originOf(value);
    if (origin) origins.add(origin);
  };
  add(request.url);
  add(request.nextUrl?.origin);
  const forwardedHost = first(request.headers.get("x-forwarded-host"));
  const host = first(request.headers.get("host"));
  const forwardedProto = first(request.headers.get("x-forwarded-proto")).toLowerCase();
  let requestProto = forwardedProto;
  try {
    requestProto = requestProto || new URL(request.url).protocol.replace(":", "");
  } catch {
    requestProto = requestProto || "https";
  }
  const proto = forwardedProto || requestProto || "https";
  if (forwardedHost) add(`${proto}://${forwardedHost}`);
  if (host) add(`${proto}://${host}`);
  for (const origin of KNOWN_APP_ORIGINS) origins.add(origin);
  return origins;
}

function sourceOrigin(headers: HeadersLike): string | null {
  const origin = headers.get("origin");
  const candidate = origin && origin !== "null" ? origin : headers.get("referer");
  return originOf(candidate);
}

/**
 * A write is allowed only when it comes from this app.
 * A present Sec-Fetch-Site must be same-origin, and Origin or Referer must match this app.
 */
export function allowsSameOriginWrite(request: RequestLike): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site && site !== "same-origin") return false;
  const source = sourceOrigin(request.headers);
  if (!source || source === "null") return false;
  return appOrigins(request).has(source);
}
