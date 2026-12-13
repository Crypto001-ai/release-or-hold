import { json } from "@/lib/http";
import { buyerPhase } from "@/lib/sale-record";
import { getStoredSale, publicSale } from "@/lib/sales";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  const sale = await getStoredSale(id);
  if (!sale) return json({ error: "Payment link not found." }, 404);
  return json({ ...publicSale(sale), phase: buyerPhase(sale, Date.now()) });
}
