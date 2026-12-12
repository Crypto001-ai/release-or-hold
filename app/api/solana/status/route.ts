import { signatureFinality } from "@/lib/chain";
import { json } from "@/lib/http";
import { explorerTx } from "@/lib/links";
import { parseSignature } from "@/lib/keys";
import { allowIp, clientIp } from "@/lib/rate-limit";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!allowIp(`status:${clientIp(request)}`, 60)) {
    return json({ error: "Too many status checks. Wait a moment." }, 429);
  }
  const signature = new URL(request.url).searchParams.get("signature")?.trim() ?? "";
  if (!parseSignature(signature)) return json({ error: "That signature is not valid." }, 400);
  try {
    const status = await signatureFinality(signature);
    return json({
      signature,
      confirmation: status.finality,
      err: status.err,
      explorer: explorerTx(signature),
    });
  } catch (error) {
    console.error("status rpc failed", error instanceof Error ? error.name : "error");
    return json({ error: "Solana could not be reached. Try again." }, 503);
  }
}
