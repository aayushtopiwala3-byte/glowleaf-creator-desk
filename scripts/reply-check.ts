// V5 A11 / B: "every real reply gets exactly one answer", checked over HTTP against a deployment.
// Practice mode only, example.com addresses, every request marked `X-Creator-Desk-Source: test` — so
// nothing is emailed and nothing shows up in the founder's views.
//
//   npx tsx scripts/reply-check.ts https://glowleaf-creator-desk.vercel.app          # Part A (two rounds)
//   npx tsx scripts/reply-check.ts https://glowleaf-creator-desk.vercel.app --late   # Part B (late reply)
//   npx tsx scripts/reply-check.ts https://glowleaf-creator-desk.vercel.app --late --advance   # closed by Advance

import "./test-source";
import { book } from "../lib/evals/files";

const args = process.argv.slice(2);
const BASE = (args.find((a) => a.startsWith("http")) ?? "http://localhost:3000").replace(/\/$/, "");
const LATE = args.includes("--late");
const WAIT_MS = 6 * 60000;

const C_HEAD = ["creator_id", "name", "email", "niche", "standard_fee", "max_fee"];
const I_HEAD = ["invite_id", "creator_id", "campaign", "deliverables", "post_deadline", "manager_email"];
const NAMES = ["Ananya Rao", "Rohan Mehta", "Priya Shah", "Arjun Nair", "Neha Kulkarni", "Kabir Singh"];

const ROUND1 = [
  "Yes, happy to do it!",
  "Can you do 12,000?",
  "Need 15k for this, I have 300k followers.",
  "bhai 10k thoda kam hai, 12k kar do",
  "Hmm, maybe. How flexible is the budget?",
  "Hi, 10,000 is not enough for us, it's 9,000",
];

type Status = { status: string; receivedAt: string; readAttempts: number; decisions: { ruleId: string; toState: string; at: string }[]; emailsAfter: { kind: string; status: string; at: string }[] };
type Sent = { inviteId: string; text: string; code: number; ms: number; result: string; messageId: string; firedAt: number };

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const getJson = async <T>(path: string): Promise<T> => (await (await fetch(`${BASE}${path}`, { headers: { Accept: "application/json" }, cache: "no-store" })).json()) as T;

async function upload(n: number): Promise<string> {
  const deadline = new Date(Date.now() + 20 * 86400000).toISOString().slice(0, 10);
  const buf = book({
    Creators: [C_HEAD, ...NAMES.slice(0, n).map((name, i) => [`C10${i + 1}`, name, `v5check.${i + 1}.${Date.now().toString(36)}@example.com`, "Skincare", 10000, 14000])],
    Invitations: [I_HEAD, ...NAMES.slice(0, n).map((_, i) => [`INV-90${i + 1}`, `C10${i + 1}`, "V5 Reply Check", "1 Reel and 2 Stories", deadline, "manager@example.com"])],
  });
  const fd = new FormData();
  fd.append("file", new Blob([new Uint8Array(buf)]), "v5-reply-check.xlsx");
  fd.append("mode", "sandbox");
  const r = await fetch(`${BASE}/api/runs`, { method: "POST", body: fd, headers: { Accept: "application/json" } });
  const j = (await r.json()) as { runId?: string; error?: string };
  if (r.status !== 201 || !j.runId) throw new Error(`upload failed: HTTP ${r.status} ${JSON.stringify(j).slice(0, 300)}`);
  return j.runId;
}

async function fire(runId: string, inviteId: string, text: string): Promise<Sent> {
  const firedAt = Date.now();
  const r = await fetch(`${BASE}/api/sandbox/runs/${runId}/replies?detail=1`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ inviteId, body: text }) });
  const j = (await r.json()) as { result?: string; messageId?: string; error?: string };
  return { inviteId, text, code: r.status, ms: Date.now() - firedAt, result: j.result ?? j.error ?? "?", messageId: j.messageId ?? "", firedAt };
}

const ANSWER_KINDS = ["counter", "clarification", "confirmation", "polite_no", "thanks", "holding", "late_ack"];

/** Waits until every reply has its one decision; returns per-reply detail. */
async function settle(runId: string, sent: Sent[]) {
  const until = Date.now() + WAIT_MS;
  let last: Record<string, Status> = {};
  const doneAt: Record<string, number> = {};
  while (Date.now() < until) {
    last = Object.fromEntries(await Promise.all(sent.map(async (s) => [s.messageId, await getJson<Status>(`/api/sandbox/runs/${runId}/replies?messageId=${encodeURIComponent(s.messageId)}`)] as const)));
    for (const s of sent) if (last[s.messageId]?.decisions?.length && !doneAt[s.messageId]) doneAt[s.messageId] = Date.now();
    if (sent.every((s) => last[s.messageId]?.decisions?.length >= 1)) break;
    await sleep(5000);
  }
  return sent.map((s) => {
    const st = last[s.messageId];
    const d = st?.decisions?.[0];
    // Answers = creator emails created after this reply arrived (real time; practice decisions carry the
    // practice clock, so their timestamps can't be compared). Each round is checked before the next is sent.
    const answers = d ? st.emailsAfter.filter((e) => ANSWER_KINDS.includes(e.kind)) : [];
    const manager = d ? st.emailsAfter.filter((e) => e.kind === "escalation" || e.kind === "late_notice") : [];
    const firstOut = [...answers, ...manager].map((e) => new Date(e.at).getTime()).sort((a, b) => a - b)[0];
    const answeredAt = firstOut ?? (d ? doneAt[s.messageId] : undefined);
    return { ...s, status: st?.status, decisions: st?.decisions?.length ?? 0, rule: d?.ruleId ?? "-", toState: d?.toState ?? "-", answers: answers.map((a) => a.kind), manager: manager.map((m) => m.kind), secondsToAnswer: answeredAt ? Math.round((answeredAt - s.firedAt) / 100) / 10 : null, attempts: st?.readAttempts };
  });
}

function print(title: string, rows: Awaited<ReturnType<typeof settle>>) {
  console.log(`\n${title}`);
  for (const r of rows) {
    console.log(`  ${r.inviteId} "${r.text}"\n    HTTP ${r.code} in ${(r.ms / 1000).toFixed(1)} s (${r.result}) → ${r.status}, ${r.decisions} decision(s), ${r.rule} → ${r.toState}, answer(s): ${r.answers.join(", ") || "none"}${r.manager.length ? `, manager: ${r.manager.join(", ")}` : ""}, answered ${r.secondsToAnswer ?? "never"} s after sending, read attempts ${r.attempts}`);
  }
  const ok = rows.every((r) => r.decisions === 1 && r.answers.length <= 1);
  const times = rows.map((r) => r.secondsToAnswer ?? Infinity).sort((a, b) => a - b);
  console.log(`  → ${ok ? "PASS" : "FAIL"}: every reply has exactly one decision and at most one answer email · slowest answer ${times.at(-1)} s, median ${times[Math.floor(times.length / 2)]} s`);
  return ok;
}

async function waiting() {
  const h = await getJson<{ repliesWaiting?: number; oldestWaitingMin?: number | null; commit?: string }>("/api/health");
  return h;
}

(async () => {
  const h0 = await waiting();
  console.log(`Reply check → ${BASE} (commit ${h0.commit}) · replies waiting before: ${h0.repliesWaiting}`);
  if (LATE) {
    const runId = await upload(1);
    console.log(`Practice run ${runId}`);
    if (args.includes("--advance")) {
      // Close it the way the spec says: "Advance" the practice clock until the invitation times out.
      for (let k = 0; k < 10; k++) {
        const st = (await getJson<{ invitations: { state: string }[] }>(`/api/runs/${runId}`)).invitations[0].state;
        if (!["INVITED", "COUNTERED", "CLARIFYING"].includes(st)) break;
        await fetch(`${BASE}/api/sandbox/runs/${runId}/advance`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json" }, body: JSON.stringify({ minutes: 5 }) });
      }
      const st = (await getJson<{ invitations: { state: string }[] }>(`/api/runs/${runId}`)).invitations[0].state;
      console.log(`\nClosed with Advance → ${st}`);
    } else {
      const first = await fire(runId, "INV-901", "Yes, happy to do it!");
      const r1 = await settle(runId, [first]);
      print("Close the invitation (accept)", r1);
    }
    const late1 = await fire(runId, "INV-901", "Actually, could we make it 13,000?");
    const r2 = await settle(runId, [late1]);
    const ok2 = print("Late reply after it was closed", r2);
    const late2 = await fire(runId, "INV-901", "Just checking you got my last message?");
    const r3 = await settle(runId, [late2]);
    const ok3 = print("Second late reply (should be logged only)", r3);
    console.log(`\nlate reply: ${r2[0].answers.join(",")} + ${r2[0].manager.join(",")}; second late reply: ${r3[0].answers.join(",") || "no email"} · drawer: ${BASE}/campaigns/${runId}?creator=INV-901`);
    process.exit(ok2 && ok3 && r2[0].answers.join() === "late_ack" && r3[0].answers.length === 0 ? 0 : 1);
  }
  const runId = await upload(6);
  console.log(`Practice run ${runId}`);
  const t1 = Date.now();
  const s1 = await Promise.all(ROUND1.map((text, i) => fire(runId, `INV-90${i + 1}`, text)));
  const r1 = await settle(runId, s1);
  const ok1 = print(`Round 1 (6 replies fired at once; all settled ${Math.round((Date.now() - t1) / 1000)} s after firing)`, r1);
  const w1 = await waiting();
  console.log(`  /health: replies waiting ${w1.repliesWaiting}${w1.oldestWaitingMin != null ? ` (oldest ${w1.oldestWaitingMin} min)` : ""}`);

  const run = await getJson<{ invitations: { inviteId: string; state: string }[] }>(`/api/runs/${runId}`);
  const round2 = run.invitations.filter((i) => i.state === "COUNTERED" || i.state === "CLARIFYING").map((i) => ({ inviteId: i.inviteId, text: i.state === "COUNTERED" ? "Fine, 11k works" : "ok let's do it at 9k" }));
  let ok2 = true;
  if (round2.length) {
    const t2 = Date.now();
    const s2 = await Promise.all(round2.map((r) => fire(runId, r.inviteId, r.text)));
    const r2 = await settle(runId, s2);
    ok2 = print(`Round 2 (${round2.length} replies fired at once; all settled ${Math.round((Date.now() - t2) / 1000)} s after firing)`, r2);
    const w2 = await waiting();
    console.log(`  /health: replies waiting ${w2.repliesWaiting}`);
  }
  const fin = await getJson<{ invitations: { inviteId: string; state: string; agreedFee: number | null }[] }>(`/api/runs/${runId}`);
  console.log(`\nStates now: ${fin.invitations.map((i) => `${i.inviteId} ${i.state}${i.agreedFee ? ` ₹${i.agreedFee}` : ""}`).join(" · ")}`);
  process.exit(ok1 && ok2 ? 0 : 1);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});
