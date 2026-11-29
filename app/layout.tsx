import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { commitSha, repoUrl } from "@/lib/env";
import { safeModelId, safeOpenRouterModelId } from "@/lib/ai/model";
import { GlobalBanners } from "@/components/GlobalBanners";

const geistSans = Geist({ variable: "--font-geist-sans", subsets: ["latin"] });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Creator Desk — creator outreach that closes inside the approved fee",
  description: "Upload a campaign roster once; the app emails every creator, negotiates inside the approved fee rules, escalates what needs the manager, and sends one summary.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export const dynamic = "force-dynamic";

const NAV = [
  { href: "/", label: "Home" },
  { href: "/sandbox", label: "Sandbox" },
  { href: "/outbox", label: "Outbox" },
  { href: "/evals", label: "Self-test" },
  { href: "/health", label: "Health" },
  { href: "/settings", label: "Settings" },
  { href: "/why", label: "Why" },
  { href: "/api-docs", label: "API" },
];

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const sha = commitSha();
  const repo = repoUrl();
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans">
        <header className="border-b border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3">
            <Link href="/" className="flex items-center gap-2">
              <span className="grid h-7 w-7 place-items-center rounded-md bg-leaf-700 text-sm font-bold text-white">CD</span>
              <span className="font-semibold text-stone-900">Creator Desk</span>
            </Link>
            <nav className="flex flex-wrap gap-1 text-sm">
              {NAV.map((n) => (
                <Link key={n.href} href={n.href} className="rounded-md px-2 py-1 text-stone-700 hover:bg-stone-100">
                  {n.label}
                </Link>
              ))}
            </nav>
          </div>
        </header>
        <div className="mx-auto w-full max-w-6xl px-4 pt-3">
          <GlobalBanners />
        </div>
        <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-5">{children}</main>
        <footer className="border-t border-stone-200 bg-white">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs text-stone-600">
            <span>All AI readings are labelled; every fee decision is made by code.</span>
            <span className="flex flex-wrap gap-3">
              <span>
                Model: <code className="mono">{safeModelId()}</code> · fallback <code className="mono">{safeOpenRouterModelId()}</code>
              </span>
              <span>
                Commit:{" "}
                {repo && sha !== "local" ? (
                  <a className="link mono" href={`${repo}/commit/${sha}`} target="_blank" rel="noreferrer">
                    {sha.slice(0, 7)}
                  </a>
                ) : (
                  <code className="mono">{sha.slice(0, 7)}</code>
                )}
              </span>
            </span>
          </div>
        </footer>
      </body>
    </html>
  );
}
