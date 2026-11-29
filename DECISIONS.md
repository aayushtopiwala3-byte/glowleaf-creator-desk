# Decisions

## Decisions already made in the build prompt (§5.4, verbatim)

- **D1** A creator who names one specific fee for the stated deliverables (e.g. "I can do it for 12,000") has said yes to that fee. If it is within max we confirm immediately, matching the brief's `INV-001 | CONFIRMED | 12000` example.
- **D2** Silence after a counter-offer or a clarification follows the chase rule: one reminder (if not already used), then NO_RESPONSE. DECLINED is reserved for an explicit no or a reply that is still unclear after clarification.
- **D3** "Your fee is too low" with no number → the one clarification asks what fee they had in mind.
- **D4** Ranges, several fees, or tentative fees → clarification, never a guess.
- **D5** A fee below standard is confirmed at the creator's own number.
- **D6** Out-of-scope asks (exclusivity, reuse in ads, deliverable or deadline changes, any new term) → ESCALATED, with an optional neutral holding note to the creator.
- **D7** Opt-out beats everything, is global (suppression list), and later invitations to that email are created as DECLINED without sending. The manager can lift a suppression on `/settings` with a reason (logged).
- **D8** Addresses on reserved test domains (`example.com`, `example.org`, `example.net`, `*.example`, `*.test`, `*.invalid`, `localhost`) are never sent to a real provider. The email is logged as "simulated (reserved test domain)" and the conversation proceeds on timers. This protects the sending domain's reputation from bounces.
- **D9** Any file ERROR rejects the whole file; nothing goes to creators; all problems are listed at once. Cosmetic issues are auto-cleaned and listed as warnings.
- **D10** A past `post_deadline` is a warning, not an error.
- **D11** ESCALATED counts as dealt with; the summary does not wait for the manager's decision.
- **D12** If invitations name different managers, each manager gets one summary covering her invitations.
- **D13** Replies after an invitation is terminal are logged and flagged "late reply" in the UI; no automatic email.
- **D14** Auto-replies are ignored and never consume the clarification or count as a reply.
- **D15** The first clear outcome locks the invitation; a later change of mind is a late reply.
- **D16** A bounced invite keeps its timers and ends NO_RESPONSE with a red "bounced" badge.
- **D17** Our own outbound subjects: `[INV-001] Collaboration invite: <campaign>` for the invite and `[INV-001] Re: Collaboration invite: <campaign>` for every later creator email (never starting with "Re:").

## Decisions added during the build

- **D18 Counter email never restates the creator's above-max number.** The prompt's counter template reads "We can't meet ₹X…", but kill criterion 1 says no outbound email may contain an amount above `max_fee`. The kill criterion wins: the counter says "We can't meet the fee you asked for, but we can offer ₹{max_fee}…".
- **D19 Money check scope.** The guard's money check (allowed set {standard, max if a counter is allowed/used, agreed}; nothing above max) applies to every email to a creator. Manager escalation emails state a within-max ask as a number ("fee ask ₹12,000 is within the approved max (₹14,000)") and an above-max ask only as "above the approved max (₹14,000)". The creator's verbatim words are quoted as evidence and are clearly marked as their words.
- **D20 Pushing without a number.** "Can you do better? I have 1M followers" with no number: before a counter it is treated as "too low with no number" (D3 → clarification asking their fee). After a counter at max (state COUNTERED) it is "refuses the max / pushes without accepting" → R-09 polite no.
- **D21 A clear decline with a fee is a counter.** "No, I need 20k" carries a firm fee, so it is evaluated by the fee rules (R-06…R-09), not as a plain decline. R-05 applies only to declines with no amount.
- **D22 Opt-out on a terminal invitation.** If a creator opts out after their invitation is already terminal, the status does not change (D15), the reply is flagged late, and the address is still added to the suppression list so no future campaign emails them.
- **D23 Summary preview.** Until the summary is sent, `GET /api/runs/{id}/summary` returns the current preview with `X-Summary-Final: false`; invitations still in progress appear as `PENDING` in the preview only. The sent summary only ever contains the four brief statuses. With several managers, the endpoint returns all lines in sheet order, and `?manager=<email>` returns exactly the body emailed to that manager.
- **D24 Live-sending switch off.** New uploads are created as sandbox runs (all email simulated, sandbox reply injection allowed) but keep the normal live timers.
- **D25 Outbox pattern.** Decisions and the emails they produce are written in one transaction (state change + message rows with status `queued`, guard already evaluated). Sending happens right after commit; anything left `queued` (e.g. a function timeout) is sent by the next tick. A row is claimed (`queued → sending`) before the provider call, so it can never be sent twice.
- **D26 Upload response wording.** UI shows "Accepted — N invitation(s) sent" where N counts invite emails created (simulated ones included, since they are logged as sent to the reserved domain). Suppressed creators are listed separately.
- **D27 Native form fallback.** The upload form posts to `/api/runs` as plain `multipart/form-data`. With JavaScript, the page intercepts and renders the result inline. Without JavaScript (browser `Accept: text/html`), the API redirects (303) to the run page; scripted clients get JSON.
- **D28 UI kit.** Tailwind with a small set of hand-written components instead of the shadcn CLI, to keep the build reproducible and fast; same look (cards, badges, tables).
- **D29 Schema bootstrap.** Tables are created idempotently on first DB use (`CREATE TABLE IF NOT EXISTS`) instead of a separate migration step, so a fresh Neon branch is ready on the first request. Local dev and the test suite use PGlite (Postgres in-process) through the same Drizzle schema.
- **D30 Missing configuration is shown, not fatal.** `lib/env.ts` validates every variable for the chosen providers and `instrumentation.ts` logs problems loudly at startup, but the app keeps serving: each problem appears as a banner on every page and on `/health`, and anything that depends on it fails visibly (e.g. a send without credentials is stored as `failed` with the reason). A missing `DATABASE_URL` on Vercel is still a hard error. Reason: the graded live link must always open.
- **D31 Keyless scheduler endpoint.** `POST /api/tick` runs the same idempotent tick as `/api/cron/tick` without a secret (a tick can only advance timers that are already due), so a GitHub Actions workflow (every 5 min) or a cron-job.org job (every 2 min) can drive it without storing credentials. `/api/cron/tick` keeps the signed variant (Bearer `CRON_SECRET` or QStash signature). Piggyback ticks on page loads and API reads, plus the 110-minute deadline sweep, cover scheduler delays.
- **D32 Model.** Pinned `gemini-3.8-flash`: the newest model marked Stable in the Flash family on https://aistudio.google.com/docs/models (checked 2026-11-29); `gemini-3-flash-preview` is preview and the 3.5/3.1 Flash-Lite models are lite. Thinking is set to `low`. If the API rejects `temperature` on this model, the call is retried once without it. `scripts/resolve-model.ts` re-checks the list against your key.
- **D33 Demo pacing.** The demo uses the prescribed 1/1/10-minute timers, so every scripted persona reply is due before the 1-minute reminder. The board resolves in about three minutes rather than eight.
- **D34 Gmail inbox privacy.** The Gmail adapter only downloads and marks read messages addressed to the app's plus-addresses (`+inv-…`) or whose bracketed subject token is the ID of an invitation that is still open; the rest of the inbox is never read. (An earlier filter accepted any `[…]` subject and picked up one unrelated notification; it was tightened and the stored copy deleted.) The public `/health` page shows only the sender's domain for unmatched mail, never the sender or subject.
