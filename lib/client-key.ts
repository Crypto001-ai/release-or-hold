import { createHash } from "node:crypto";

/** Identity from the last forwarding hop, so a caller-supplied prefix cannot mint new buckets. */
export function clientIdentity(headers: { get(name: string): string | null }): string {
  const forwarded = headers.get("x-forwarded-for");
  let address = "";
  if (forwarded) {
    const parts = forwarded.split(",").map((part) => part.trim()).filter(Boolean);
    address = parts[parts.length - 1] ?? "";
  }
  if (!address) address = headers.get("x-real-ip")?.trim() ?? "";
  if (!address) address = "unknown";
  return createHash("sha256").update(address).digest("hex").slice(0, 20);
}

/** Visitor bucket is unique per client. The global bucket is shared. */
export function rateBuckets(name: string, identity: string): { visitor: string; all: string } {
  return { visitor: `${name}:${identity}`, all: `${name}:all` };
}

/** One visitor, one sale, and one shared ceiling. */
export function pollBuckets(name: string, identity: string, saleId: string): { visitor: string; sale: string; all: string } {
  return {
    visitor: `${name}:${identity}`,
    sale: `${name}:sale:${saleId}`,
    all: `${name}:all`,
  };
}
