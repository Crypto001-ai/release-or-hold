import "server-only";

import { clientIdentity, pollBuckets, rateBuckets } from "./client-key";
import { sql } from "./db";

const WINDOW_SQL = `insert into request_budget (bucket, window_start, hits)
values ($1, now(), 1)
on conflict (bucket) do update set
  hits = case
    when request_budget.window_start < now() - interval '60 seconds' then 1
    else request_budget.hits + 1
  end,
  window_start = case
    when request_budget.window_start < now() - interval '60 seconds' then now()
    else request_budget.window_start
  end
returning hits`;

/** One visitor and the whole app must both be under the cap. Fails closed. */
export async function takeClientBudget(
  request: Request,
  name: string,
  perClient: number,
  globalLimit: number,
): Promise<boolean> {
  const buckets = rateBuckets(name, clientIdentity(request.headers));
  const visitor = await takeBudget(buckets.visitor, perClient);
  if (!visitor) return false;
  return takeBudget(buckets.all, globalLimit);
}

/** Visitor, sale, and app must all be under the cap. Fails closed. */
export async function takePollBudget(
  request: Request,
  name: string,
  saleId: string,
  perClient: number,
  perSale: number,
  globalLimit: number,
): Promise<boolean> {
  if (!/^[A-Za-z0-9_-]{16}$/.test(saleId)) return false;
  const buckets = pollBuckets(name, clientIdentity(request.headers), saleId);
  if (!(await takeBudget(buckets.visitor, perClient))) return false;
  if (!(await takeBudget(buckets.sale, perSale))) return false;
  return takeBudget(buckets.all, globalLimit);
}

/** Shared one-minute cap. Fails closed if the counter cannot be saved. */
export async function takeBudget(bucket: string, limit: number): Promise<boolean> {
  try {
    const rows = await sql<{ hits: number }>(WINDOW_SQL, [bucket]);
    return Number(rows[0]?.hits ?? limit + 1) <= limit;
  } catch (error) {
    console.error("budget failed", error instanceof Error ? error.name : "error");
    return false;
  }
}

export class BusyError extends Error {
  constructor() {
    super("busy");
    this.name = "BusyError";
  }
}
