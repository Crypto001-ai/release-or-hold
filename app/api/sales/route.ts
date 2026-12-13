import { takeClientBudget } from "@/lib/budget";
import { isConfigurationError } from "@/lib/config";
import { json, readBody, tooLarge } from "@/lib/http";
import { allowsSameOriginWrite } from "@/lib/same-origin";
import { publicSale, createStoredSale } from "@/lib/sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  if (tooLarge(request)) return json({ error: "Request is too large." }, 413);
  const body = await readBody(request);
  if (!body) return json({ error: "Send a sale." }, 400);
  if (!(await takeClientBudget(request, "sales", 6, 60))) return json({ error: "Too many new sales. Wait a moment." }, 429);
  try {
    const sale = await createStoredSale(
      {
        vendorWallet: typeof body.vendorWallet === "string" ? body.vendorWallet : "",
        token: typeof body.token === "string" ? body.token : "",
        ngnAmount: typeof body.ngnAmount === "number" ? body.ngnAmount : Number(body.ngnAmount),
        streetBufferPct: typeof body.streetBufferPct === "number" ? body.streetBufferPct : Number(body.streetBufferPct),
      },
      request,
    );
    return json(publicSale(sale));
  } catch (error) {
    if (isConfigurationError(error)) {
      return json({ error: "Live rates are unavailable right now." }, 503);
    }
    const message = error instanceof Error ? error.message : "Could not create the sale.";
    return json({ error: message }, 400);
  }
}
