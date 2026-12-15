import { serverReadiness } from "@/lib/config";
import { json } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  return json(serverReadiness());
}
