// Brand theme for the UI (V3 §4): name, initials and primary colour come from brand_profile, so another
// brand can re-skin the app without code. A primary colour is only applied if white text on it passes AA.

import { eq } from "drizzle-orm";
import type { Exec } from "../db/client";
import { brandProfile } from "../db/schema";
import { TOKENS, tint, usablePrimary } from "./tokens";
import { initialsOf } from "./copy";

export interface BrandTheme {
  name: string;
  initials: string;
  primary: string;
  primarySoft: string;
}

export async function brandTheme(db: Exec): Promise<BrandTheme> {
  try {
    const b = (await db.select().from(brandProfile).where(eq(brandProfile.isActive, true)).limit(1))[0];
    const name = b?.name ?? "Your brand";
    const primary = usablePrimary(b?.primaryColor) ?? TOKENS.leaf;
    return { name, initials: (b?.initials || initialsOf(name)).slice(0, 2).toUpperCase(), primary, primarySoft: primary === TOKENS.leaf ? TOKENS.leafSoft : tint(primary) };
  } catch {
    return { name: "Your brand", initials: "YB", primary: TOKENS.leaf, primarySoft: TOKENS.leafSoft };
  }
}
