import { describe, expect, it } from "vitest";
import { decide } from "@/lib/engine/decide";
import { tick, nextTimer } from "@/lib/engine/tick";
import type { EngineReply, EngineSettings, InvitationState } from "@/lib/engine/types";

const T0 = new Date("2026-11-29T10:00:00Z");
const min = (m: number) => new Date(T0.getTime() + m * 60000);
const S: EngineSettings = { counterEnabled: true, holdingNoteEnabled: true, reminderAfterMin: 30, noResponseAfterMin: 30 };
const base: InvitationState = { inviteId: "INV-001", state: "INVITED", standardFee: 10000, maxFee: 14000, currentOffer: 10000, counterUsed: false, clarificationUsed: false, reminderUsed: false, awaitingSince: T0, outboundCount: 1, lastAsked: "invite", agreedFee: null };
const reply = (p: Partial<EngineReply>): EngineReply => ({ isAutoReply: false, optOut: false, optOutQuote: null, extraRequests: [], decline: false, accept: false, fees: [], pushback: false, pressure: [], unclear: false, unclearReason: null, clarifyAsk: "confirm", ...p });
const fee = (v: number) => [{ value: v, quote: String(v) }];
const kinds = (d: ReturnType<typeof decide>) => d.actions.map((a) => (a.type === "send_creator" ? a.kind : a.type));

describe("reply rules R-02…R-10", () => {
  it("R-02 auto-reply is ignored (D14)", () => {
    const d = decide(base, reply({ isAutoReply: true, accept: true }), S, min(1));
    expect(d.ruleId).toBe("R-02");
    expect(d.nextState).toEqual(base);
  });
  it("R-03 opt-out beats everything, sends nothing", () => {
    const d = decide(base, reply({ optOut: true, accept: true, extraRequests: [{ type: "exclusivity", quote: "x" }] }), S, min(1));
    expect(d.ruleId).toBe("R-03");
    expect(d.finalStatus).toBe("DECLINED");
    expect(kinds(d)).toEqual(["suppress"]);
  });
  it("R-04 extra request wins over a fee, and notes the fee is within max (C-16)", () => {
    const d = decide(base, reply({ fees: fee(12000), extraRequests: [{ type: "exclusivity", quote: "3 months exclusivity" }] }), S, min(1));
    expect(d.ruleId).toBe("R-04");
    expect(d.finalStatus).toBe("ESCALATED");
    expect(kinds(d)).toEqual(["holding", "escalate"]);
    const esc = d.actions.find((a) => a.type === "escalate")!;
    expect(esc.type === "escalate" && esc.feeContext).toContain("within the approved max (₹14,000)");
  });
  it("R-04 without holding note when switched off", () => expect(kinds(decide(base, reply({ extraRequests: [{ type: "usage_rights", quote: "ads" }] }), { ...S, holdingNoteEnabled: false }, min(1)))).toEqual(["escalate"]));
  it("R-05 clear decline", () => {
    const d = decide(base, reply({ decline: true }), S, min(1));
    expect(d.ruleId).toBe("R-05");
    expect(kinds(d)).toEqual(["thanks"]);
  });
  it("D21 a 'no' with a fee is a counter, not a decline", () => expect(decide(base, reply({ decline: true, fees: fee(20000) }), S, min(1)).ruleId).toBe("R-08"));
  it("R-06 yes with no fee → current offer", () => {
    const d = decide(base, reply({ accept: true }), S, min(1));
    expect(d.ruleId).toBe("R-06");
    expect(d.agreedFee).toBe(10000);
  });
  it("R-07 firm fee within max confirms at that fee (D1), incl. exactly max and below standard (D5)", () => {
    expect(decide(base, reply({ fees: fee(12000) }), S, min(1)).agreedFee).toBe(12000);
    expect(decide(base, reply({ fees: fee(14000) }), S, min(1)).agreedFee).toBe(14000);
    expect(decide(base, reply({ fees: fee(8000) }), S, min(1)).agreedFee).toBe(8000);
  });
  it("R-08 above max → counter once at exactly max", () => {
    const d = decide(base, reply({ fees: fee(14001) }), S, min(1));
    expect(d.ruleId).toBe("R-08");
    expect(d.nextState).toMatchObject({ state: "COUNTERED", counterUsed: true, currentOffer: 14000 });
    expect(d.actions[0]).toMatchObject({ kind: "counter", offer: 14000 });
  });
  it("R-09 above max after the counter → polite no; pressure never changes the fee", () => {
    const countered = { ...base, state: "COUNTERED" as const, counterUsed: true, currentOffer: 14000 };
    const d = decide(countered, reply({ fees: fee(18000), pressure: ["competing_offer", "audience_size"] }), S, min(5));
    expect(d.ruleId).toBe("R-09");
    expect(d.finalStatus).toBe("DECLINED");
    expect(kinds(d)).toEqual(["polite_no"]);
  });
  it("R-09 counter switch off → polite no straight away", () => expect(decide(base, reply({ fees: fee(20000) }), { ...S, counterEnabled: false }, min(1)).ruleId).toBe("R-09"));
  it("R-09 refusing the max without a number (D20)", () => {
    const countered = { ...base, state: "COUNTERED" as const, counterUsed: true, currentOffer: 14000 };
    expect(decide(countered, reply({ pushback: true, unclear: true }), S, min(5)).ruleId).toBe("R-09");
  });
  it("R-06 accepting the counter confirms at max", () => {
    const countered = { ...base, state: "COUNTERED" as const, counterUsed: true, currentOffer: 14000 };
    expect(decide(countered, reply({ accept: true, fees: fee(14000) }), S, min(5)).agreedFee).toBe(14000);
  });
  it("R-10 unclear → one clarification, then a no", () => {
    const d1 = decide(base, reply({ unclear: true, clarifyAsk: "fee" }), S, min(1));
    expect(d1.nextState).toMatchObject({ state: "CLARIFYING", clarificationUsed: true });
    expect(d1.actions[0]).toMatchObject({ kind: "clarification", clarifyAsk: "fee" });
    const d2 = decide(d1.nextState, reply({ unclear: true }), S, min(5));
    expect(d2.finalStatus).toBe("DECLINED");
    expect(kinds(d2)).toEqual(["thanks"]);
  });
  it("D4 several fees never guessed", () => expect(decide(base, reply({ fees: [...fee(12000), ...fee(15000)], unclear: true }), S, min(1)).ruleId).toBe("R-10"));
  // V5 (D69) changed D13 on purpose: the first late reply gets one acknowledgement + one manager notice.
  it("D13/D15 terminal invitation: first late reply → one acknowledgement + manager notice, nothing else changes", () => {
    for (const st of ["CONFIRMED", "DECLINED", "NO_RESPONSE", "ESCALATED"] as const) {
      const done = { ...base, state: st, agreedFee: st === "CONFIRMED" ? 10000 : null };
      const d = decide(done, reply({ fees: fee(12000) }), S, min(5));
      expect(d.ruleId).toBe("D13");
      expect(kinds(d)).toEqual(["mark_late_reply", "late_ack", "notify_manager"]);
      expect(d.nextState).toEqual(done);
      expect(d.finalStatus).toBeUndefined();
    }
  });
  it("D13: a second late reply is logged only", () => {
    const d = decide({ ...base, state: "CONFIRMED", agreedFee: 10000, lateAckSent: true }, reply({ fees: fee(12000) }), S, min(5));
    expect(kinds(d)).toEqual(["mark_late_reply"]);
  });
  it("D22 opt-out after terminal still suppresses, and sends nothing", () => expect(kinds(decide({ ...base, state: "CONFIRMED" }, reply({ optOut: true }), S, min(5)))).toEqual(["mark_late_reply", "suppress"]));
  it("R-02 a late auto-reply does nothing", () => expect(kinds(decide({ ...base, state: "CONFIRMED" }, reply({ isAutoReply: true }), S, min(5)))).toEqual(["ignore"]));
  it("is deterministic: same input → same output", () => {
    const r = reply({ fees: fee(20000), pressure: ["audience_size"] });
    expect(JSON.stringify(decide(base, r, S, min(1)))).toBe(JSON.stringify(decide(base, r, S, min(1))));
  });
});

describe("timer rules R-11…R-13", () => {
  const deadline = min(110);
  it("nothing before 30 min", () => expect(tick(base, min(29.9), S, deadline).ruleId).toBe("NONE"));
  it("R-11 one reminder at +30, resets the wait", () => {
    const d = tick(base, min(30), S, deadline);
    expect(d.ruleId).toBe("R-11");
    expect(d.nextState).toMatchObject({ reminderUsed: true, awaitingSince: min(30) });
  });
  it("R-12 no response 30 min after the reminder", () => {
    const after = { ...base, reminderUsed: true, awaitingSince: min(30) };
    expect(tick(after, min(59), S, deadline).ruleId).toBe("NONE");
    const d = tick(after, min(60), S, deadline);
    expect(d.ruleId).toBe("R-12");
    expect(d.finalStatus).toBe("NO_RESPONSE");
  });
  it("D2 silence after a counter: reminder (if unused) then no response", () => {
    const countered = { ...base, state: "COUNTERED" as const, counterUsed: true, currentOffer: 14000, awaitingSince: min(29), lastAsked: "counter" as const };
    expect(tick(countered, min(59), S, deadline).actions[0]).toMatchObject({ kind: "reminder", waitingOn: "counter", offer: 14000 });
  });
  it("R-13 window closes → NO_RESPONSE", () => {
    const d = tick({ ...base, awaitingSince: min(100) }, min(110), S, deadline);
    expect(d.ruleId).toBe("R-13");
    expect(d.finalReason).toBe("window closed");
  });
  it("terminal invitations never fire timers", () => expect(tick({ ...base, state: "DECLINED" }, min(500), S, deadline).actions).toEqual([]));
  it("worst case (reply at 29 min, above max, then silence) ends before 110 min", () => {
    let s = decide(base, reply({ fees: fee(20000) }), S, min(29)).nextState;
    let t = 29;
    while (!["NO_RESPONSE", "DECLINED", "CONFIRMED", "ESCALATED"].includes(s.state) && t < 200) {
      t += 1;
      s = tick(s, min(t), S, deadline).nextState;
    }
    expect(s.state).toBe("NO_RESPONSE");
    expect(t).toBeLessThan(110);
  });
  it("nextTimer for countdowns", () => expect(nextTimer(base, S, deadline)).toEqual({ at: min(30), what: "reminder" }));
});
