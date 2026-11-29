// Creates the 2-minute QStash schedule that hits /api/cron/tick, or prints cron-job.org setup.
//   QSTASH_TOKEN=... NEXT_PUBLIC_SITE_URL=https://your-app.vercel.app npx tsx scripts/create-qstash-schedule.ts

import { Client } from "@upstash/qstash";

(async () => {
  const site = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (!site) throw new Error("Set NEXT_PUBLIC_SITE_URL to the production URL");
  const destination = `${site}/api/cron/tick`;
  if (!process.env.QSTASH_TOKEN) {
    console.log(`No QSTASH_TOKEN. Use cron-job.org instead (free, 1-minute minimum):
  1. Create a job → URL: ${destination}
  2. Schedule: every 2 minutes
  3. Advanced → Request method: POST · Headers: Authorization: Bearer <CRON_SECRET>
  4. Save, then check /health shows a fresh "Last scheduled tick".`);
    return;
  }
  const client = new Client({ token: process.env.QSTASH_TOKEN, ...(process.env.QSTASH_URL ? { baseUrl: process.env.QSTASH_URL } : {}) });
  // Same scheduleId → re-running updates the schedule instead of creating a duplicate.
  const s = await client.schedules.create({ destination, cron: "*/2 * * * *", scheduleId: "creator-desk-tick", method: "POST", retries: 2 });
  console.log("Schedule created:", s.scheduleId, "→", destination);
  const all = await client.schedules.list();
  for (const x of all) console.log(`  schedule ${x.scheduleId}: ${x.cron} → ${x.destination}${x.isPaused ? " (paused)" : ""}`);
})();
