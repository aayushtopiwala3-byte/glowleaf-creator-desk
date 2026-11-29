import type { Metadata, Viewport } from "next";
import { Fraunces, Plus_Jakarta_Sans, Geist_Mono } from "next/font/google";
import Link from "next/link";
import "./globals.css";
import { commitSha, repoUrl } from "@/lib/env";
import { safeModelId } from "@/lib/ai/model";
import { getDb } from "@/lib/db/client";
import { brandTheme, type BrandTheme } from "@/lib/ui/brand";
import { GlobalBanners } from "@/components/GlobalBanners";
import { DesktopNav, MobileTabBar } from "@/components/Nav";
import { IconGear, IconPlus } from "@/components/icons";
import { CommandPalette, PaletteButton } from "@/components/CommandPalette";

const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], display: "swap" });
const jakarta = Plus_Jakarta_Sans({ variable: "--font-jakarta", subsets: ["latin"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });

export const metadata: Metadata = {
  title: "Creator Desk — lock your creator campaign in an afternoon",
  description: "Upload your campaign roster once. We email every creator, negotiate inside your approved fees, bring you only the decisions that need you, and send one summary.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#FBF7F2" };

export const dynamic = "force-dynamic";

async function theme(): Promise<BrandTheme> {
  try {
    return await brandTheme(await getDb());
  } catch {
    return { name: "Your brand", initials: "CD", primary: "#2F6B4F", primarySoft: "#E4F0E8" };
  }
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const sha = commitSha();
  const repo = repoUrl();
  const t = await theme();
  return (
    <html lang="en-IN" className={`${fraunces.variable} ${jakarta.variable} ${geistMono.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col font-sans" style={{ ["--leaf" as string]: t.primary, ["--leaf-soft" as string]: t.primarySoft }}>
        <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-lg focus:bg-paper focus:px-3 focus:py-2">
          Skip to content
        </a>
        <header className="frost sticky top-0 z-40 border-b border-line">
          <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
            <Link href="/" className="flex items-center gap-2.5">
              <span className="grid h-9 w-9 place-items-center rounded-2xl bg-leaf font-display text-sm font-semibold text-white shadow-sm">{t.initials}</span>
              <span className="leading-tight">
                <span className="block font-display text-[17px] font-semibold text-ink">Creator Desk</span>
                <span className="block text-[11px] text-ink-soft">{t.name}</span>
              </span>
            </Link>
            <DesktopNav />
            <div className="flex items-center gap-2">
              <PaletteButton />
              <Link href="/campaigns/new" className="btn btn-primary hidden sm:inline-flex" data-testid="nav-new-campaign">
                <IconPlus className="text-base" /> New campaign
              </Link>
              <Link href="/settings" aria-label="Settings" className="grid h-10 w-10 place-items-center rounded-full text-xl text-ink-soft hover:bg-black/5 hover:text-ink">
                <IconGear />
              </Link>
            </div>
          </div>
        </header>
        <div className="mx-auto w-full max-w-6xl px-4 pt-3">
          <GlobalBanners />
        </div>
        <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 md:pb-10">
          {children}
        </main>
        <footer className="border-t border-line pb-24 md:pb-0">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-2 px-4 py-4 text-xs text-ink-soft">
            <span>Every fee decision is made by code inside your approved maximum. AI only reads replies, and its readings are labelled.</span>
            <span className="flex flex-wrap items-center gap-3">
              <Link href="/settings#under-the-hood" className="link">Under the hood</Link>
              <span>
                Model <code className="mono">{safeModelId()}</code>
              </span>
              <span>
                Build{" "}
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
        <MobileTabBar />
        <CommandPalette />
      </body>
    </html>
  );
}
