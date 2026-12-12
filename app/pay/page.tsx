import type { Metadata } from "next";
import { headers } from "next/headers";
import { Suspense } from "react";
import { PayExperience } from "@/components/PayExperience";
import { isInAppBrowser } from "@/lib/links";
import { cleanLabel } from "@/lib/sale-link";

type Search = Record<string, string | string[] | undefined>;

function one(value: string | string[] | undefined): string {
  return Array.isArray(value) ? value[0] ?? "" : value ?? "";
}

export async function generateMetadata({ searchParams }: { searchParams: Promise<Search> }): Promise<Metadata> {
  const params = await searchParams;
  const label = cleanLabel(one(params.label));
  const ngn = one(params.ngn);
  const token = one(params.token);
  return {
    title: ngn ? `Pay ₦${ngn}` : "Pay",
    description: `${label} is requesting${ngn ? ` ₦${ngn}` : " a payment"}${token ? ` in ${token}` : ""}.`,
  };
}

export default async function PayPage() {
  const userAgent = (await headers()).get("user-agent") ?? "";
  return (
    <Suspense fallback={<p className="pt-8 text-sm text-stone-500">Loading payment…</p>}>
      <PayExperience inAppHint={isInAppBrowser(userAgent)} />
    </Suspense>
  );
}
