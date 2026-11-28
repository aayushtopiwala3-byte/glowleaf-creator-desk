// Writes every golden roster file (build prompt §11.2) into fixtures/. Run: npx tsx scripts/make-test-files.ts
import { mkdirSync, writeFileSync, copyFileSync, existsSync } from "fs";
import { buildFixtureFiles } from "../lib/evals/files";

const OUT = "fixtures";
mkdirSync(OUT, { recursive: true });
const files = buildFixtureFiles();
for (const [name, data] of Object.entries(files)) writeFileSync(`${OUT}/${name}`, data);
if (existsSync("Glowleaf_Input_Template.xlsx")) copyFileSync("Glowleaf_Input_Template.xlsx", `${OUT}/official_template.xlsx`);
console.log(`wrote ${Object.keys(files).length} files to ${OUT}/`);
