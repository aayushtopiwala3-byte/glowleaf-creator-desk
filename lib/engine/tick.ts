// Timer rules R-11…R-13 (build prompt §5.3). Pure.

import type { Decision, EngineSettings, InvitationState } from "./types";
import { isTerminal } from "./types";

export function tick(state: InvitationState, now: Date, settings: EngineSettings, runDeadlineAt: Date): Decision {
  const s = { ...state };
  if (isTerminal(s.state)) return { nextState: s, actions: [], ruleId: "NONE", explanation: "Terminal: no timers." };

  // R-13: the run window closes — guarantees the summary inside two hours.
  if (now.getTime() >= runDeadlineAt.getTime()) {
    return {
      nextState: { ...s, state: "NO_RESPONSE" },
      actions: [],
      finalStatus: "NO_RESPONSE",
      finalReason: "window closed",
      ruleId: "R-13",
      explanation: "The run's reporting window closed before this invitation finished, so it is marked NO_RESPONSE (window closed). No further contact.",
    };
  }

  const since = s.awaitingSince ?? now;
  const waitedMin = (now.getTime() - since.getTime()) / 60000;

  // R-11: one reminder.
  if (!s.reminderUsed && waitedMin >= settings.reminderAfterMin) {
    return {
      nextState: { ...s, reminderUsed: true, awaitingSince: now },
      actions: [{ type: "send_creator", kind: "reminder", offer: s.currentOffer, waitingOn: s.lastAsked }],
      ruleId: "R-11",
      explanation: `No reply ${settings.reminderAfterMin} min after our ${s.lastAsked}. Sent the one reminder.`,
      whatWouldChange: `A reply within ${settings.noResponseAfterMin} min is processed normally; silence ends as NO_RESPONSE.`,
    };
  }

  // R-12: still silent after the reminder.
  if (s.reminderUsed && waitedMin >= settings.noResponseAfterMin) {
    return {
      nextState: { ...s, state: "NO_RESPONSE" },
      actions: [],
      finalStatus: "NO_RESPONSE",
      finalReason: "no reply after reminder",
      ruleId: "R-12",
      explanation: `Still no reply ${settings.noResponseAfterMin} min after the reminder. Marked NO_RESPONSE; not contacted again.`,
    };
  }

  return { nextState: s, actions: [], ruleId: "NONE", explanation: "Waiting." };
}

/** When the next timer fires (for countdowns). Null if terminal. */
export function nextTimer(state: InvitationState, settings: EngineSettings, runDeadlineAt: Date): { at: Date; what: "reminder" | "no_response" | "window_close" } | null {
  if (isTerminal(state.state) || !state.awaitingSince) return null;
  const base = state.awaitingSince.getTime();
  const t = !state.reminderUsed
    ? { at: new Date(base + settings.reminderAfterMin * 60000), what: "reminder" as const }
    : { at: new Date(base + settings.noResponseAfterMin * 60000), what: "no_response" as const };
  if (runDeadlineAt.getTime() <= t.at.getTime()) return { at: runDeadlineAt, what: "window_close" };
  return t;
}
