// V3 §4.3-4 "What happened": the creator's story in 1–3 plain sentences, built by code from the audit log
// (decisions + the manager's resolution). Every sentence traces to a logged rule — nothing is invented.

import { formatInr } from "../format";
import { topicFromReason } from "./copy";

interface Dec {
  ruleId: string;
  explanation?: string;
  toState?: string;
  inputs: unknown;
  createdAt: Date;
  note?: string | null;
}

interface InvLike {
  creatorName: string;
  standardFee: number;
  maxFee: number;
  agreedFee: number | null;
  escalationReason: string | null;
  finalReason: string | null;
}

const fee = (inputs: unknown): number | null => {
  const f = (inputs as { fees?: { value: number }[] } | null)?.fees;
  return f && f.length === 1 ? f[0].value : null;
};

export function storyFor(inv: InvLike, decisions: Dec[], resolution: { decision: string; note: string | null } | null, opts: { holdingNoteSent?: boolean } = {}): string[] {
  const holding = opts.holdingNoteSent ?? true;
  const first = inv.creatorName.split(" ")[0] || "They";
  const out: string[] = [];
  const max = formatInr(inv.maxFee);
  let lastAsk: number | null = null;
  for (const d of decisions) {
    const rule = d.ruleId.replace("+GUARD", "");
    const ask = fee(d.inputs);
    if (d.ruleId === "R-01+GUARD") {
      out.push(`We didn't send ${first}'s invite: a safety check found a fee above ${max} in your file's text, so nothing went to ${first}.`);
      continue;
    }
    switch (rule) {
      case "R-01":
        out.push(`We invited ${first} at your standard fee, ${formatInr(inv.standardFee)}.`);
        break;
      case "R-06":
        out.push(`${first} said yes, so it's locked at ${formatInr(inv.agreedFee)}.`);
        break;
      case "R-07":
        out.push(`${first} asked for ${formatInr(ask ?? inv.agreedFee)}${(ask ?? 0) > inv.standardFee ? ` — within your max of ${max}` : ""}, so it's locked at that.`);
        break;
      case "R-08":
        lastAsk = ask;
        out.push(`${first} asked for ${ask ? formatInr(ask) : "more"}. Your max is ${max}, so we offered ${max} once.`);
        break;
      case "R-09":
        out.push(lastAsk || ask ? `${first} still wanted more than ${max}, so we politely closed it.` : `${first} pushed back on ${max}, so we politely closed it.`);
        break;
      case "R-10":
        out.push(d.toState === "DECLINED" ? `Still unclear, so we treated it as a no and thanked them.` : `${first}'s reply wasn't clear, so we asked one short question.`);
        break;
      case "R-05":
        out.push(`${first} said no, so we thanked them.`);
        break;
      case "R-03":
        out.push(`${first} asked not to be emailed again — we won't.`);
        break;
      case "V-28":
        out.push(`${first} opted out earlier, so we didn't email them.`);
        break;
      case "R-04":
        out.push(`${first} asked about ${topicFromReason(inv.escalationReason ?? inv.finalReason)}. That's your call, so we paused and flagged it for you${d.ruleId.includes("GUARD") || !holding ? "" : ` — ${first} got a neutral note saying you'll reply`}.`);
        break;
      case "R-11":
        out.push(`No reply, so we sent one friendly nudge.`);
        break;
      case "R-12":
        out.push(`Still no reply after the nudge, so we stopped there.`);
        break;
      case "R-13":
        out.push(`The campaign window closed before ${first} replied.`);
        break;
      case "D13":
        out.push(
          (d.explanation ?? "").includes("Sent the creator one short acknowledgement")
            ? `${first} wrote again after it closed — we thanked them once and told you. Nothing changed.`
            : `${first} wrote again after it closed — we logged it. Nothing changed.`,
        );
        break;
      case "R-02":
        break;
    }
    if (d.ruleId.includes("GUARD")) out.push(`A safety check stopped one of our emails, so we paused ${first} for you.`);
  }
  if (resolution) {
    const what = resolution.decision === "approved" ? "You approved it and we sent your reply." : resolution.decision === "declined" ? "You declined politely and we sent your reply." : resolution.decision === "dismissed" ? "You dismissed it — nothing was sent." : "You chose to reply yourself.";
    out.push(what);
  }
  // Keep the story short: the invite line plus the last few meaningful beats.
  if (out.length <= 3) return out;
  return [out[0], ...out.slice(-3)].filter((s, i, a) => a.indexOf(s) === i).slice(0, 4);
}
