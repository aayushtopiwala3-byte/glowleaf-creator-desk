// GET /api/template — the official roster template, byte-for-byte.

import { readFileSync } from "fs";
import path from "path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const buf = readFileSync(path.join(/*turbopackIgnore: true*/ process.cwd(), "fixtures", "official_template.xlsx"));
    return new Response(new Uint8Array(buf), {
      headers: {
        "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        "Content-Disposition": 'attachment; filename="Glowleaf_Input_Template.xlsx"',
      },
    });
  } catch {
    return Response.redirect("/Glowleaf_Input_Template.xlsx", 302);
  }
}
