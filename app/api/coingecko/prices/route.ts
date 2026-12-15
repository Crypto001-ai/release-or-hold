import { isConfigurationError } from "@/lib/config";
import { ATTRIBUTION } from "@/lib/copy";
import { getPrices } from "@/lib/coingecko";
import { json } from "@/lib/http";
import { allowsSameOriginWrite } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  try {
    const prices = await getPrices(request);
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
  } catch (error) {
    if (isConfigurationError(error)) {
      return json({ error: "Live CoinGecko rates are unavailable. Nothing was estimated.", attribution: ATTRIBUTION }, 503);
    }
    console.error("prices failed", error instanceof Error ? error.name : "error");
    return json({ error: "Live CoinGecko rates are unavailable. Nothing was estimated.", attribution: ATTRIBUTION }, 503);
  }
}
