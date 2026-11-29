// Freeze step (V2 §6). Dry run by default — prints exactly what it would delete.
//
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts                  # dry run (default)
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts --apply          # delete
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts --keep <id,id>   # keep these instead of newest demo + newest live
//
// Keeps the newest demo run and the newest live run; deletes every other run (sandbox and test runs) with
// its invitations, messages, readings and decisions; removes global suppression rows created by sandbox
// runs. Audit/cost logs, settings and the brand profile are kept.

import { getDb } from "../lib/db/client";
import { applyFreeze, describePlan, planFreeze } from "../lib/jobs/freeze";

(async () => {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  const keepArg = args[args.indexOf("--keep") + 1];
  const keep = args.includes("--keep") && keepArg ? keepArg.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the database you want to freeze.");
  const db = await getDb();
  const plan = await planFreeze(db, keep);
  console.log(describePlan(plan));
  if (!apply) {
    console.log("\nDry run only — nothing was deleted. Re-run with --apply to delete.");
    process.exit(0);
  }
  await applyFreeze(db, plan);
  console.log("\nDeleted.");
  process.exit(0);
})().catch((e) => {
  console.error(e.message);
  process.exit(1);
});
