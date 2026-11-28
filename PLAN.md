# Glowleaf Creator Desk — Build Plan (V1)

Source of truth: `Glowleaf_BUILD_PROMPT_V1.md` (the build prompt) and the Mesa brief. This file is the working plan; decisions live in `DECISIONS.md`.

## Principle
Code decides, AI reads, the manager judges. Every fee decision, status change, timer and email is deterministic code in `lib/engine` + `lib/jobs`. Gemini Flash only turns a creator's free-text reply into structured facts, which a deterministic checker verifies before the engine sees them.

## File tree
```
app/
  page.tsx                      home: upload card, template download, demo button, recent runs, banners
  runs/[runId]/page.tsx         run page: Do this now, money + impact strips, invitation table, summary preview, error report
  runs/[runId]/inv/[inviteId]/  invitation page: timeline, Why panel, guard results, reading feedback
  sandbox/ outbox/ evals/ health/ settings/ why/ api-docs/
  api/runs (POST)               upload → validate → create run → invites
  api/runs/[runId] (GET)        run + invitations
  api/runs/[runId]/summary      text/plain summary, X-Summary-Final
  api/inbound/resend            Resend webhook (email.received / bounced / delivered)
  api/cron/tick                 scheduler entry (QStash signature or Bearer CRON_SECRET)
  api/sandbox/runs/[runId]/replies | advance   sandbox-only reply injection + clock
  api/demo                      creates the demo sandbox run
  api/evals/run                 runs the golden suite live
  api/template                  serves the official template byte-for-byte
lib/engine/   states.ts types.ts decide.ts tick.ts rules.ts   (pure, no I/O)
lib/roster/   money.ts dates.ts normalise.ts parse.ts validate.ts types.ts
lib/reply/    clean.ts rulesReader.ts aiReader.ts checker.ts toEngine.ts types.ts
lib/ai/       model.ts pricing.ts gemini.ts cache.ts
lib/email/    templates.ts subjects.ts guard.ts reserved.ts match.ts transport.ts resend.ts gmail.ts
lib/jobs/     createRun.ts inbound.ts apply.ts dispatch.ts tick.ts summary.ts demo.ts
lib/db/       schema.ts ddl.ts client.ts
lib/          env.ts settings.ts counts.ts format.ts
scripts/      make-test-files.ts harness.ts create-qstash-schedule.ts resolve-model.ts
tests/        unit/*.test.ts golden/*.test.ts
fixtures/     official_template.xlsx + generated F-01…F-17 files, replies.json
```

## Data model
See build prompt §8. Tables: brand_profile, runs, creators, run_creators, invitations, messages, reply_readings, decisions, escalations, summaries, suppression, ai_calls, ai_cache, settings, system_events, reading_feedback, scheduled_replies. Schema is created idempotently at first use (`lib/db/ddl.ts`, `CREATE TABLE IF NOT EXISTS`), so a fresh Neon branch works with no manual migration step. Local dev and tests use PGlite (in-process Postgres) through the same Drizzle schema.

## Message flow
1. Upload → parse (tolerant) → validate (collect all errors) → REJECTED run + rejection notice to valid managers, or ACTIVE run + one invite per invitation.
2. Every outbound email is created inside the transaction that made the decision (outbox pattern), guard-checked at creation, then dispatched after commit (`queued → sent | simulated | failed | blocked`). Stuck `queued` rows are re-dispatched by the tick.
3. Inbound email → idempotent insert → match to invitation → clean → read (AI → checker, or rules) → engine `decide` under a row lock → actions.
4. Tick (QStash/cron + piggyback on page loads and API GETs, throttled to 30 s) → scheduled sandbox replies → queued AI retries → engine `tick` per open invitation → summaries → dispatch.

## Phases
P0 scaffold + env + DB + home + deploy · P1 roster parser/validation/POST /api/runs · P2 engine/templates/guard + unit tests · P3 transport/inbound/matching/outbox · P4 AI reader/checker/rules/cache/cost · P5 tick/sweep/escalations/summaries · P6 UI pages · P7 harness/demo/golden/deploy · P8 docs/freeze.

## Test list
- Unit: money parser, date parser, header/sheet matching, every V-rule, every R-rule, D-decisions, quote stripper, reserved domains, subject builders, summary formatter (exact string), guard checks 1–9, rules reader, checker.
- Golden: F-01…F-17 through `createRun` on PGlite; C-01…C-22 through the real pipeline in sandbox mode with (a) recorded AI outputs and (b) rules-only reader; run-level 4-invitation brief example; double tick idempotency; duplicate inbound idempotency.
- Kill criteria asserted in tests and on `/evals`.
- Harness `scripts/harness.ts` against any base URL, with `--prove-it-catches`.
