"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const TABS = [
  { href: "/", label: "Sale" },
  { href: "/rates", label: "Rates" },
  { href: "/calculator", label: "Calculator" },
];

export function Nav() {
  const pathname = usePathname();
  if (pathname.startsWith("/pay")) return null;

  return (
    <nav className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-[#f7f3eb]/95 backdrop-blur">
      <div className="mx-auto flex max-w-md pb-[env(safe-area-inset-bottom)]">
        {TABS.map((tab) => {
          const active = pathname === tab.href;
          return (
            <Link
              key={tab.href}
              href={tab.href}
              className={`flex-1 py-4 text-center text-sm ${active ? "font-semibold text-ink" : "text-stone-500"}`}
            >
              {tab.label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
