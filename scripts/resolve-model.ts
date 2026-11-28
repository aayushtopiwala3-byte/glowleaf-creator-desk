// Lists the Gemini models available to GEMINI_API_KEY and prints the newest stable Flash
// (not preview, not lite, not experimental). Compare with PINNED_MODEL in lib/ai/model.ts.
//   GEMINI_API_KEY=... npx tsx scripts/resolve-model.ts

import { GoogleGenAI } from "@google/genai";
import { PINNED_MODEL } from "../lib/ai/model";

(async () => {
  const key = process.env.GEMINI_API_KEY;
  if (!key) throw new Error("Set GEMINI_API_KEY");
  const ai = new GoogleGenAI({ apiKey: key });
  const ids: string[] = [];
  for await (const m of await ai.models.list()) if (m.name) ids.push(m.name.replace(/^models\//, ""));
  const flash = ids.filter((id) => /flash/.test(id) && !/preview|lite|exp|latest|tts|audio|image|live/.test(id));
  const ver = (id: string) => (id.match(/gemini-(\d+(?:\.\d+)?)/)?.[1] ? parseFloat(id.match(/gemini-(\d+(?:\.\d+)?)/)![1]) : 0);
  flash.sort((a, b) => ver(b) - ver(a));
  console.log("Stable Flash candidates:", flash.join(", ") || "(none)");
  console.log("Newest stable Flash:", flash[0] ?? "(none)");
  console.log("Pinned in lib/ai/model.ts:", PINNED_MODEL, flash.includes(PINNED_MODEL) ? "✓ available" : "✗ NOT in the list — update PINNED_MODEL or set GEMINI_MODEL");
})();
