import { ATTRIBUTION } from "@/lib/copy";
import { getPrices } from "@/lib/coingecko";
import { json } from "@/lib/http";
import { allowIp, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!allowIp(`prices:${clientIp(request)}`, 30)) {
    return json({ error: "Too many rate checks. Wait a moment and try again.", attribution: ATTRIBUTION }, 429);
  }
  const prices = await getPrices();
  if (!prices) {
    return json(
      {
        error: "Live CoinGecko rates are unavailable. Nothing was estimated.",
        attribution: ATTRIBUTION,
      },
      503,
    );
  }
  return json(prices);
}
