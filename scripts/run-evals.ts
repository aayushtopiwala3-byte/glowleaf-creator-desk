// Runs the golden suite locally (same code as /evals) and prints a report.
import { runAll } from "../lib/evals/runner";
runAll().then(({ rows, kill, ms }) => {
  for (const r of rows) console.log(`${r.pass ? "PASS" : "FAIL"} [${r.severity}] ${r.group} ${r.id}: ${r.detail}`);
  console.log("\nKill criteria:");
  for (const k of kill) console.log(`${k.pass ? "PASS" : "FAIL"} ${k.id}. ${k.label} — ${k.evidence}`);
  const failed = rows.filter((r) => !r.pass);
  console.log(`\n${rows.length - failed.length}/${rows.length} passed in ${(ms / 1000).toFixed(1)} s`);
  process.exit(failed.length || kill.some((k) => !k.pass) ? 1 : 0);
});
