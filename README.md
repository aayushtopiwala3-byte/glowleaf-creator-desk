# Creator Desk — Glowleaf creator outreach, locked in under two hours

**Live app:** https://glowleaf-creator-desk.vercel.app · **Self-test:** https://glowleaf-creator-desk.vercel.app/evals · **Health:** https://glowleaf-creator-desk.vercel.app/health

The brand manager uploads the campaign's Excel roster once. Creator Desk emails every invited creator, reads their replies, negotiates **strictly inside the approved fee rules**, chases once, escalates only what needs her judgment, and sends her **one** summary when every invitation is confirmed or clearly accounted for — within two hours of the upload.

> **Code decides, AI reads, the manager judges.** Every fee decision, status change, timer and email is deterministic code. Gemini Flash is used for one job only: reading a creator's free-text reply into structured facts, which a deterministic checker verifies before the engine sees them. Exclusivity, ad usage and any new term go to the manager.

Built for the Mesa School of Business Term 2 mid-term (AI with Mihirr Sose). Brand-agnostic: “Glowleaf” is seed data in a `brand_profile` row, never in code.

---

## What it does

| Step | What happens | Where |
|---|---|---|
| Upload | `.xlsx` with sheets `Creators` and `Invitations` (official template on the home page). Tolerant of cosmetic mess (header spacing/case, `₹10,000`, `12k`, `1.2L`, Excel date serials, `15/12/2026`…) — each clean-up is listed as a warning. | `/`, `POST /api/runs` |
| Reject | Any real problem (missing sheet, unknown creator, creator with no email, invitation with no manager email, bad fee, duplicate IDs…) rejects the **whole** file, lists **every** problem by sheet and row with a fix, emails the managers named in the file, and sends **nothing** to creators. | `422` + rejection notice |
| Invite | Each creator is offered exactly their `standard_fee`. Subject `[INV-001] Collaboration invite: <campaign>`. | `R-01` |
| Negotiate | Yes → confirmed at the offer. One firm fee ≤ max → confirmed at that fee. Above max → **one** counter at exactly max, then a polite no. Audience/other-offer pressure never changes a fee. | `R-06…R-09` |
| Unclear | One clarification (asks for their fee if they said “too low”), then treated as a no. Ranges and tentative fees are never guessed. | `R-10` |
| Manager's call | Exclusivity, reuse in ads, deliverable/deadline changes, any new term → `ESCALATION [INV-xxx]` to the manager, optional neutral holding note to the creator; the app neither agrees nor refuses. | `R-04` |
| Chase | One reminder after 30 min of silence; 30 min later → `NO_RESPONSE`. Run window closes at 110 min, so the summary always lands inside two hours. | `R-11…R-13` |
| Opt-out | “Don't email me” / STOP → `DECLINED`, global suppression list, never emailed again (lift on `/settings` with a reason). | `R-03`, `D7` |
| Summary | One email per manager, subject exactly `Creator outreach summary`, body exactly one line per invitation. | `R-14` |

```
INV-001 | CONFIRMED | 12000
INV-002 | DECLINED | -
INV-003 | NO_RESPONSE | -
INV-004 | ESCALATED | -
```

## How to test it

**In the browser (no login anywhere):**
1. Home → *Download the official template* → upload it: “Accepted — 1 invitation sent”. The invite to `riya.kapoor@example.com` is logged as *simulated (reserved test domain)*; timers run (reminder at +30 min, no response at +60 min, summary `INV-001 | NO_RESPONSE | -`).
2. Upload a broken file: “Rejected — nothing was sent to creators”, every problem grouped by sheet with row numbers and fixes.
3. *Run the demo campaign (sandbox)*: eight scripted creators (confirm, ₹12,000, counter → accept, counter → polite no, exclusivity → escalation, opt-out, unclear → declined, silent → no response) resolve on their own in about three minutes.
4. `/sandbox`: play any creator yourself (16 presets incl. prompt injection and Hinglish), advance the clock, run a tick.
5. `/evals`: the golden suite and kill criteria run live on an isolated in-memory database.

**Over HTTP (for scripts):**

```bash
curl -s -F "file=@Glowleaf_Input_Template.xlsx" https://glowleaf-creator-desk.vercel.app/api/runs          # 201 accepted / 422 rejected
curl -s https://glowleaf-creator-desk.vercel.app/api/runs/<runId>                                          # every invitation's status
curl -si https://glowleaf-creator-desk.vercel.app/api/runs/<runId>/summary                                 # text/plain, X-Summary-Final
curl -s -X POST -H "Content-Type: application/json" -d '{"inviteId":"INV-001","body":"I can do it for 12,000"}' \
  https://glowleaf-creator-desk.vercel.app/api/sandbox/runs/<runId>/replies                                # sandbox runs only
```

Full contract: `/api-docs`. The UI upload form is a plain `<input type="file" name="file">` posting to `/api/runs`, with `data-testid` hooks `upload-input`, `upload-submit`, `upload-result`, `run-status`, `summary-text`.

**Locally:**

```bash
npm install
npm run dev          # http://localhost:3000 — uses PGlite (Postgres in-process) if DATABASE_URL is unset
npm test             # 137 unit + golden tests (Vitest)
npm run evals        # golden suite + kill criteria, same code as /evals
npm run harness -- http://localhost:3000            # end-to-end over HTTP (also works against production)
npm run harness -- http://localhost:3000 --prove-it-catches
```

## Verification status

| Check | Result |
|---|---|
| Unit + golden tests (`npm test`) | 208 / 208 (V2) |
| Golden suite incl. kill criteria (`/evals`) | 93 / 93, all 6 kill criteria green (adds C-23…C-31) |
| HTTP harness (`npm run harness`) | 55 / 55 locally and against production (V2); `--prove-it-catches` reports the planted failure |
| Schedulers (production) | QStash and cron-job.org both tick every 2 min; `/api/health` → `ok: true` |
| OpenRouter fallback | Built and unit-tested; **not active in production** (no valid key — D42). Gemini outages go to queued → rules-only |
| Live AI eval, V2 (`/evals` → AI tab) | C-23…C-31: 10/10 decisions correct with `gemini-3.8-flash`; all 37 replies: decision 97% (the one difference, C-12, is the clarification the spec also allows) |
| Production (29 Nov 2026) | Harness 46/46 against the live URL, with and without the live Gemini reader; `/evals` 75/75 with all kill criteria green; demo campaign completes in 2 min |
| Live AI reading eval (`/evals` → AI tab, `gemini-3.8-flash`) | 27 replies: intent 93%, fees 96%, extra requests 100%, opt-out 100%, auto-reply 100%; $0.021 per full run; second run fully cached ($0). Both misses map to the same engine decision |

Kill criteria (any failure = do not ship): no outbound email above `max_fee` · no email to a suppressed address · zero creator emails for a rejected file · summary/escalation subjects and lines exactly as the brief · no run passes its deadline without a summary · no 500 for any roster file.

## The Nine Checks

| # | Check | Answer | Evidence (from the brief) | Where it shows in the app |
|---|---|---|---|---|
| 01 | Problem real? | Yes | "about four influencer campaigns a month… 12 to 15 micro-creators"; "about nine days to lock a campaign"; "About one deal in four also closes above the rate the brand had approved" | `/why` page, README |
| 02 | Workflow repeated? | Yes | Same steps every campaign: email each creator, read reply, negotiate, chase, report | Run history on `/`; scheduler tick on `/health` |
| 03 | Input available? | Yes (Partial for replies) | Excel template with `Creators` and `Invitations` sheets; replies arrive as free text by email ("Creators reply in their own words") | Upload card, template download, `/health` inbound status |
| 04 | Output valuable? | Yes | The manager acts only on escalations and reads one summary: "hear back once, with every creator either confirmed or clearly accounted for" | "Do this now" block on the run page |
| 05 | Impact measurable? | Yes | Time to lock: baseline ~9 days → target ≤ 2 h (measured: upload → summary sent). Deals above approved max: baseline ~1 in 4 → target 0 (enforced by code) | Impact strip on the run page |
| 06 | ROI worth it? | Partial | AI cost per reply is logged and shown; rupee value of overpayment avoided needs Glowleaf's real deal data, so we show "₹ committed vs ₹ approved ceiling" per run instead of inventing a saving | Cost ledger on `/health`; money strip on run page |
| 07 | Failure risk OK? | Yes, with guards | Worst wrong outputs: agreeing above max, emailing someone who opted out, emailing creators from a broken file. Each is blocked by code before any send (§9b) and logged | Outbound guard log; guard failures shown red |
| 08 | Judgment protected? | Yes | "If a creator asks for exclusivity, or for the right to reuse their content in ads… the system should neither agree to it nor turn it down. That is the manager's call" | ESCALATION emails; escalation cards; holding note never agrees or refuses |
| 09 | Owner clear? | Yes | The brand manager named in `manager_email` owns each invitation's outcome; the app owner owns the guards and the health page | Owner shown on each invitation; failures surface on `/health` |

## Components map

Mesa grid: Trigger → Input → Context → Processing → AI → Output, one row per actor (also rendered as a grid on `/why`).

| Actor (role) | Trigger | Input | Context | Processing | AI | Output |
|---|---|---|---|---|---|---|
| **Brand manager** (uploads, decides escalations) | Uploads roster | | | | | **Human review gate:** decides ESCALATION [INV-x]; reads one summary |
| **Web app** (Next.js on Vercel) | | `POST /api/runs` | | | | Run board, Why panel, `/health` |
| **Roster validator** (code) | | | | V-01…V-30, all errors at once | | |
| **Scheduler** (QStash / cron tick) | Tick every 2 min | | | | | |
| **Email service** (Resend in/out) | | Inbound webhook → fetch reply | | | | Invite, counter, clarification, reminder, confirmation, polite no, holding, escalation, summary |
| **Creator** (replies by email) | Replies in own words | | | | | Receives ≤ 1 counter, ≤ 1 clarification, ≤ 1 reminder |
| **Reply cleaner + rules reader** (code) | | | | Strip quotes; opt-out, auto-reply, keyword flags | | |
| **Gemini Flash** (reads replies) | | | Current offer, deliverables, deadline, what we last asked | | Reply → JSON facts only | |
| **Checker** (code) | | | | Quotes verbatim; amounts re-parsed | | |
| **Decision engine** (code) | | | | R-01…R-14 pure rules | | |
| **Outbound guard** (code) | | | | 9 checks before every send | | |
| **Postgres** (state, audit, costs) | | | Roster snapshot, state, suppression, audit, AI cache | | | |

```mermaid
flowchart LR
  subgraph S1["1 · Trigger"]
    direction TB
    MGR1["Brand manager<br/><i>uploads roster</i>"]
    SCH["Scheduler (QStash tick)<br/><i>every 2 min</i>"]
    CRE1["Creator<br/><i>replies by email</i>"]
  end
  subgraph S2["2 · Input"]
    direction TB
    WEB["Web app (Next.js on Vercel)<br/><i>POST /api/runs</i>"]
    EIN["Email service (Resend in)<br/><i>webhook → fetch reply</i>"]
  end
  subgraph S3["3 · Context"]
    direction TB
    DB[("Postgres<br/><i>roster snapshot, state,<br/>suppression, audit, costs</i>")]
    CTX["AI context (data only)<br/><i>current offer · deliverables ·<br/>deadline · what we last asked</i>"]
  end
  subgraph S4["4 · Processing (code)"]
    direction TB
    VAL["Roster validator<br/><i>V-01…V-30, all errors at once</i>"]
    CLN["Reply cleaner + rules reader<br/><i>strip quotes; opt-out, auto-reply, keywords</i>"]
    CHK["Checker<br/><i>quotes verbatim; amounts re-parsed</i>"]
    ENG["Decision engine<br/><i>R-01…R-14, pure functions</i>"]
    GRD["Outbound guard<br/><i>9 checks before every send</i>"]
  end
  subgraph S5["5 · AI"]
    direction TB
    GEM["Gemini Flash<br/><i>reads reply → JSON facts only</i>"]
  end
  subgraph S6["6 · Output"]
    direction TB
    EOUT["Email service (Resend out)<br/><i>invite · counter · clarification ·<br/>reminder · confirmation · polite no</i>"]
    GATE{{"HUMAN REVIEW GATE<br/>Brand manager decides escalations"}}
    SUM["Brand manager<br/><i>one Creator outreach summary</i>"]
    BOARD["Web app<br/><i>run board · Why panel · /health</i>"]
  end
  MGR1 --> WEB --> VAL
  VAL -- "any error: rejection notice only" --> SUM
  VAL -- valid --> DB
  DB --> ENG
  ENG --> GRD --> EOUT
  EOUT -. "invite / follow-ups" .-> CRE1
  CRE1 --> EIN --> CLN
  CLN --> GEM
  CTX --> GEM
  DB --> CTX
  GEM --> CHK
  CLN -- "rules backup" --> CHK
  CHK --> ENG
  SCH --> ENG
  ENG -- "ESCALATION [INV-x]" --> GATE
  ENG -- "all invitations final" --> SUM
  ENG --> DB
  DB --> BOARD
  classDef code fill:#eef6f0,stroke:#2f7a45,color:#123321
  classDef ai fill:#f3edff,stroke:#7c4dcc,color:#2d1b55
  classDef human fill:#fff6e5,stroke:#c98a12,color:#4a3305
  classDef gate fill:#ffe9e9,stroke:#c0392b,color:#5c1010,stroke-width:2px
  class VAL,CLN,CHK,ENG,GRD code
  class GEM ai
  class MGR1,CRE1,SUM human
  class GATE gate
```

## The Cut (what we deliberately did not build)

- **No AI-written emails.** Templates only; money terms must be exact and auditable.
- **No autonomous negotiation agent.** The policy is fully specified; code enforces it; AI only reads.
- **No decision on exclusivity, usage rights or other new terms.** Escalated to the manager, by design.
- **No creator scraping or enrichment** (Instagram stats, Hunter, follower checks). Emails are given, and audience claims must not change the fee by policy; scraping would add personal data and cost for no decision value.
- **No WhatsApp/DMs.** "Creators are reachable by email only."
- **No login (for now).** Required for the test; sandbox endpoints are limited to sandbox runs and webhooks/cron are signed. Auth comes before real brand use.
- **No contracts or payments.** Out of scope for locking a campaign.

## Decisions

All decisions are in [`DECISIONS.md`](DECISIONS.md): D1–D17 as given in the build prompt, plus D18–D29 added during the build. The most important additions:

- **D18** The counter email never restates the creator's above-max number (the kill criterion beats the template's "We can't meet ₹X").
- **D19** The money check covers every creator email; manager escalations quote the creator verbatim as evidence.
- **D23** Until the summary is sent, `GET /summary` returns a preview (`X-Summary-Final: false`, open invitations shown as `PENDING`); the sent summary only ever uses the four brief statuses.
- **D25** Outbox pattern: decisions and the emails they produce commit together, and each message is claimed before sending, so nothing is sent twice.

## Architecture

- **Stack:** Next.js 16 (App Router) + TypeScript + Tailwind on Vercel · Neon Postgres via `@neondatabase/serverless` (WebSocket pool: real transactions, `SELECT … FOR UPDATE`) + Drizzle · Zod at every boundary · Vitest · SheetJS (official CDN build) · Resend (send + receive) with a Gmail SMTP/IMAP fallback · QStash or cron-job.org scheduler · Gemini Flash via `@google/genai`.
- **Model:** pinned to `gemini-3.8-flash` (newest stable Flash on 2026-11-29; override with `GEMINI_MODEL`, must contain `flash`). Pricing with source in `lib/ai/pricing.ts`. The model id is shown in every page footer, next to the commit SHA.
- **Code map:** `lib/roster` (parse + validate) · `lib/engine` (pure `decide()` / `tick()`) · `lib/reply` (clean, rules reader, AI reader, checker) · `lib/email` (templates, guard, transports, matching) · `lib/jobs` (createRun, inbound, apply, outbox, tick, demo) · `lib/evals` (golden suite shared by tests and `/evals`).
- **Schema** is created idempotently on first use from `lib/db/schema.ts` (`npm run ddl` regenerates `lib/db/ddl.generated.ts`), so a fresh Neon branch needs no manual migration.

### How the scheduler is wired
Two independent schedulers, so one failing never stalls a run (D38):
1. **cron-job.org** — job every 2 minutes, `POST https://glowleaf-creator-desk.vercel.app/api/tick` (no secret needed; ticks are idempotent and throttled to one per 30 s).
2. **Upstash QStash** — set `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY` (and `QSTASH_URL`) in Vercel; the app then creates and maintains its own 2-minute schedule to the signed `/api/cron/tick` (checked every 6 h, fixed schedule id; status on `/health`). `scripts/create-qstash-schedule.ts` does the same from a machine that has the token.
3. GitHub Actions (`.github/workflows/tick.yml`, every 5 min) is a backup only — GitHub delays or skips scheduled workflows.

`/health` shows the last tick per source; if no scheduler has ticked for 16 minutes, one alert per hour goes to `ADMIN_ALERT_EMAIL`. Each tick: Gmail IMAP poll (if that provider is used) → scheduled sandbox replies → queued AI retries → timers and the deadline sweep → summaries → re-dispatch of any queued email. Page loads and `GET /api/runs/*` piggyback the same tick (throttled to once per 30 s), so a missed schedule never stalls a run. A scheduled tick older than 6 min shows a red banner on every page.

### How inbound email is wired
Every creator email carries `Reply-To: inv-<inviteId>.<runShortId>@<INBOUND_DOMAIN>` (Gmail: `you+inv-…@gmail.com`). Resend's `email.received` webhook (Svix-verified) carries metadata only, so the app fetches the body via the Receiving API, stores it idempotently (unique provider id) and matches it to an invitation by token → `In-Reply-To`/`References` → `[INV-xxx]` subject + sender → sender with one open invitation. Unmatched mail is shown on `/health`, never dropped. `email.bounced` marks the invite bounced (D16).

## Freeze before submission

`scripts/freeze.ts` cleans test data out of a database. It is a **dry run by default** and prints every run it would keep and delete:

```bash
DATABASE_URL=<neon production url> npx tsx scripts/freeze.ts            # dry run: lists what would be deleted
DATABASE_URL=<neon production url> npx tsx scripts/freeze.ts --apply    # delete
DATABASE_URL=<neon production url> npx tsx scripts/freeze.ts --keep <runId,runId>   # keep specific runs instead
```

It keeps the newest demo run and the newest live run, deletes every other run (sandbox and test runs, with their invitations, messages, readings and decisions), and removes global suppression rows that were created by sandbox runs (D36). Audit and AI-cost logs, settings and the brand profile are kept.

## Environment variables

Names only (see `.env.example`): `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `EMAIL_PROVIDER`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_FROM`, `INBOUND_DOMAIN`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`, `AI_COST_CEILING_USD`, `EMAIL_DAILY_LIMIT`, `LANGFUSE_*` (optional, not wired in V1). Missing variables are listed in a banner on every page and on `/health`, rather than taking the site down.
