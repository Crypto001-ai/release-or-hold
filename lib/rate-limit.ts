type Bucket = { stamps: number[] };

const buckets = new Map<string, Bucket>();
const upstream: number[] = [];

function allow(stamps: number[], limit: number, windowMs: number, now: number): boolean {
  const fresh = stamps.filter((stamp) => now - stamp < windowMs);
  stamps.length = 0;
  stamps.push(...fresh);
  if (stamps.length >= limit) return false;
  stamps.push(now);
  return true;
}

export function allowIp(key: string, limit: number, windowMs = 60_000, now = Date.now()): boolean {
  const bucket = buckets.get(key) ?? { stamps: [] };
  buckets.set(key, bucket);
  return allow(bucket.stamps, limit, windowMs, now);
}

/** Caps paid or rate-limited upstream calls for the whole process. */
export function allowUpstream(limit = 30, windowMs = 60_000, now = Date.now()): boolean {
  return allow(upstream, limit, windowMs, now);
}

export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first.slice(0, 80);
  }
  return request.headers.get("x-real-ip")?.slice(0, 80) || "unknown";
}
