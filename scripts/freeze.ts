// Freeze step (V2 §6) and full wipe (V4 §1.4). Dry run by default — prints exactly what it would delete.
//
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts                  # dry run (default)
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts --apply          # delete
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts --keep <id,id>   # keep these instead of newest demo + newest live
//
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts --all            # dry run of the FULL wipe
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts --all --apply    # asks you to type WIPE PRODUCTION
//   DATABASE_URL=<neon url> npx tsx scripts/freeze.ts --all --apply --yes   # no prompt
//
// Freeze keeps the newest demo run and the newest live run made by a person; deletes every other run
// with its invitations, messages, readings and decisions; removes global suppression rows created by
// sandbox runs. Audit/cost logs, settings and the brand profile are kept.
//
// --all deletes every run (live, practice, automated test, rejected), every message, reading, decision,
// escalation, resolution, post-deal record, creator note, summary, AI cache entry and cost log row,
// every suppression row, and system events older than now. It keeps brand_profile and settings.

import { createInterface } from "readline/promises";
import { getDb } from "../lib/db/client";
import { applyFreeze, applyWipe, describePlan, describeWipe, planFreeze, planWipe } from "../lib/jobs/freeze";

const CONFIRM = "WIPE PRODUCTION";

(async () => {
  const args = process.argv.slice(2);
  const apply = args.includes("--apply");
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL to the database you want to freeze.");
  const db = await getDb();

  if (args.includes("--all")) {
    const plan = await planWipe(db);
    console.log(describeWipe(plan));
    if (!apply) {
      console.log("\nDry run only — nothing was deleted. Re-run with --all --apply to delete.");
      process.exit(0);
    }
    if (!args.includes("--yes")) {
      const rl = createInterface({ input: process.stdin, output: process.stdout });
      const typed = (await rl.question(`\nType ${CONFIRM} to delete all of the above: `)).trim();
      rl.close();
      if (typed !== CONFIRM) {
        console.log("Not confirmed — nothing was deleted.");
        process.exit(1);
      }
    }
    await applyWipe(db, plan);
    console.log("\nWiped. Brand profile and settings were kept.");
    process.exit(0);
  }

  const keepArg = args[args.indexOf("--keep") + 1];
  const keep = args.includes("--keep") && keepArg ? keepArg.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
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
