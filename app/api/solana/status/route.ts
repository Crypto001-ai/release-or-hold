import { BusyError, takeClientBudget } from "@/lib/budget";
import { peekFinality, signatureFinality } from "@/lib/chain";
import { isConfigurationError } from "@/lib/config";
import { json } from "@/lib/http";
import { explorerTx } from "@/lib/links";
import { parseSignature } from "@/lib/keys";
import { allowsSameOriginWrite } from "@/lib/same-origin";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  const signature = new URL(request.url).searchParams.get("signature")?.trim() ?? "";
  if (!parseSignature(signature)) return json({ error: "That signature is not valid." }, 400);
  const fresh = peekFinality(signature);
  if (fresh) {
    return json({ signature, confirmation: fresh.finality, err: fresh.err, explorer: explorerTx(signature) });
  }
  if (!(await takeClientBudget(request, "solana-status", 40, 800))) {
    const saved = peekFinality(signature, 30_000);
    if (saved) {
      return json({ signature, confirmation: saved.finality, err: saved.err, explorer: explorerTx(signature) });
    }
    return json({ error: "Too many status checks. Wait a moment." }, 429);
  }
  try {
    const status = await signatureFinality(signature);
    return json({
      signature,
      confirmation: status.finality,
      err: status.err,
      explorer: explorerTx(signature),
    });
  } catch (error) {
    if (error instanceof BusyError) return json({ error: "Solana is busy. Try again." }, 503);
    if (isConfigurationError(error)) return json({ error: "Solana could not be reached. Try again." }, 503);
    console.error("status rpc failed", error instanceof Error ? error.name : "error");
    return json({ error: "Solana could not be reached. Try again." }, 503);
  }
}
