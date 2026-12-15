import type { Metadata } from "next";
import { headers } from "next/headers";
import { PayExperience } from "@/components/PayExperience";
import { PayState } from "@/components/PayStates";
import { isInAppBrowser } from "@/lib/links";
import { decimalToRaw } from "@/lib/money";
import { buyerPhase, paymentPreview, type StoredSale } from "@/lib/sale-record";
import { getStoredSale } from "@/lib/sales";
import { tokenBySymbol, type TokenSymbol } from "@/lib/tokens";
import type { SaleLink } from "@/lib/sale-link";

export const dynamic = "force-dynamic";

function toLink(sale: StoredSale): SaleLink | null {
  const token = tokenBySymbol(sale.token);
  const raw = token ? decimalToRaw(sale.tokenAmount, token.decimals) : null;
  if (!token || !raw) return null;
  return {
    id: sale.id,
    to: sale.vendorWallet,
    ngn: sale.ngnAmount,
    token: token.symbol as TokenSymbol,
    amt: sale.tokenAmount,
    raw,
    mint: sale.mint,
    ref: sale.reference,
    rate: sale.streetRate,
    exp: sale.expiresAt,
  };
}

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const sale = await getStoredSale(id).catch(() => null);
  const phase = buyerPhase(sale, Date.now());
  const preview = paymentPreview({
    phase,
    ngnAmount: sale?.ngnAmount,
  });
  return {
    title: preview.title,
    description: preview.description,
    openGraph: { title: preview.title, description: preview.description },
    twitter: { title: preview.title, description: preview.description },
  };
}

export default async function ShortPayPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sale = await getStoredSale(id).catch(() => null);
  const phase = buyerPhase(sale, Date.now());
  if (phase !== "open" || !sale) {
    return (
      <PayState
        kind={phase === "open" ? "missing" : phase}
        wallet={sale?.vendorWallet}
        ngn={sale?.ngnAmount}
        amount={sale?.tokenAmount}
        token={sale?.token}
      />
    );
  }
  const link = toLink(sale);
  if (!link) return <PayState kind="missing" />;
  const userAgent = (await headers()).get("user-agent") ?? "";
  return <PayExperience inAppHint={isInAppBrowser(userAgent)} sale={link} />;
}
