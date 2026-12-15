import { takeClientBudget } from "@/lib/budget";
import { getConnection } from "@/lib/chain";
import { isConfigurationError } from "@/lib/config";
import { json } from "@/lib/http";
import { allowsSameOriginWrite } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let cached: { blockhash: string; lastValidBlockHeight: number; at: number } | null = null;
let inflight: Promise<{ blockhash: string; lastValidBlockHeight: number }> | null = null;

export async function GET(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  const now = Date.now();
  if (cached && now - cached.at < 2_000) {
    return json({ blockhash: cached.blockhash, lastValidBlockHeight: cached.lastValidBlockHeight });
  }
  if (!(await takeClientBudget(request, "solana-read", 15, 120))) {
    if (cached && now - cached.at < 30_000) {
      return json({ blockhash: cached.blockhash, lastValidBlockHeight: cached.lastValidBlockHeight });
    }
    return json({ error: "Solana is busy. Try again." }, 429);
  }
  try {
    if (!inflight) {
      inflight = getConnection()
        .getLatestBlockhash("confirmed")
        .then((latest) => ({ blockhash: latest.blockhash, lastValidBlockHeight: latest.lastValidBlockHeight }))
        .finally(() => {
          inflight = null;
        });
    }
    const latest = await inflight;
    cached = { ...latest, at: Date.now() };
    return json(latest);
  } catch (error) {
    if (isConfigurationError(error)) return json({ error: "Solana could not be reached." }, 503);
    console.error("blockhash failed", error instanceof Error ? error.name : "error");
    return json({ error: "Solana could not be reached." }, 503);
  }
}
