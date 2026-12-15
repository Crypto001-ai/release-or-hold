import Link from "next/link";

export default function NotFound() {
  return (
    <main className="pt-10">
      <p className="text-xs uppercase tracking-[0.18em] text-stone-500">Release or Hold</p>
      <h1 className="mt-2 font-display text-4xl font-semibold">Nothing here</h1>
      <p className="mt-3 text-stone-600">That address is not a payment link.</p>
      <Link href="/" className="mt-6 inline-block text-sm underline">
        Back to the vendor desk
      </Link>
    </main>
  );
}
