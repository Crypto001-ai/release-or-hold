import { PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddress } from "@solana/spl-token";
import { takeClientBudget } from "@/lib/budget";
import { getConnection } from "@/lib/chain";
import { isConfigurationError } from "@/lib/config";
import { json, readBody, tooLarge } from "@/lib/http";
import { allowsSameOriginWrite } from "@/lib/same-origin";
import { parseAddress } from "@/lib/keys";
import { tokenByMint } from "@/lib/tokens";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!allowsSameOriginWrite(request)) return json({ error: "Open this page to continue." }, 403);
  if (tooLarge(request)) return json({ error: "Request is too large." }, 413);
  const body = await readBody(request);
  const payer = typeof body?.payer === "string" ? parseAddress(body.payer) : null;
  const vendor = typeof body?.vendor === "string" ? parseAddress(body.vendor) : null;
  const mint = typeof body?.mint === "string" ? body.mint.trim() : "";
  const token = tokenByMint(mint);
  if (!payer || !vendor || !token || token.native) {
    return json({ error: "Send the payer, vendor, and accepted token." }, 400);
  }
  if (!(await takeClientBudget(request, "solana-prepare", 10, 80))) {
    return json({ error: "Solana is busy. Try again." }, 429);
  }
  try {
    const mintKey = new PublicKey(mint);
    const source = await getAssociatedTokenAddress(mintKey, payer, true);
    const destination = await getAssociatedTokenAddress(mintKey, vendor, true);
    const accounts = await getConnection().getMultipleAccountsInfo([source, destination]);
    return json({
      sourceExists: Boolean(accounts[0]),
      destinationExists: Boolean(accounts[1]),
    });
  } catch (error) {
    if (isConfigurationError(error)) return json({ error: "Solana could not be reached." }, 503);
    console.error("prepare failed", error instanceof Error ? error.name : "error");
    return json({ error: "Solana could not be reached." }, 503);
  }
}
