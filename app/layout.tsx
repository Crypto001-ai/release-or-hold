import type { Metadata, Viewport } from "next";
import { Fraunces, Outfit } from "next/font/google";
import { Nav } from "@/components/Nav";
import "./globals.css";

const sans = Outfit({ subsets: ["latin"], variable: "--font-sans" });
const display = Fraunces({ subsets: ["latin"], variable: "--font-display" });

export const metadata: Metadata = {
  title: { default: "Release or Hold", template: "%s · Release or Hold" },
  description: "1-tap Solana payments and a clear release-or-hold answer for vendors.",
  applicationName: "Release or Hold",
};

export const viewport: Viewport = {
  themeColor: "#ebe4d8",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className={`${sans.variable} ${display.variable} font-sans text-ink antialiased`}>
        <div className="mx-auto min-h-dvh w-full max-w-md px-4 pb-28 pt-6">{children}</div>
        <Nav />
      </body>
    </html>
  );
}
