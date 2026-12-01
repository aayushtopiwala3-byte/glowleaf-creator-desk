# Creator Desk — lock your creator campaign in an afternoon

**Live app:** https://glowleaf-creator-desk.vercel.app · **Under the hood (for reviewers):** [Settings → Under the hood](https://glowleaf-creator-desk.vercel.app/settings#under-the-hood) · [Self-test `/evals`](https://glowleaf-creator-desk.vercel.app/evals) · [Health `/health`](https://glowleaf-creator-desk.vercel.app/health) · [API `/api-docs`](https://glowleaf-creator-desk.vercel.app/api-docs)

You upload your campaign roster once. Creator Desk emails every creator, reads their replies, negotiates **strictly inside the fees you approved**, nudges anyone who goes quiet, brings you **only the decisions that need you**, and sends you **one** summary when every creator is locked or accounted for — inside two hours of the upload.

> **Code decides, AI reads, you judge.** Every fee decision, status change, timer and email is deterministic code. Gemini Flash has one job: reading a creator's free-text reply into structured facts, which a deterministic checker verifies before the engine sees them. Exclusivity, ad usage and any new term come to you.

Built for the Mesa School of Business Term 2 mid-term (AI with Mihirr Sose). Brand-agnostic: "Glowleaf" is seed data in a `brand_profile` row (name, colour, initials — editable in Settings), never in code.

![Today — what needs you](docs/screenshots/v3/today.png)

---

## The founder journey in 4 steps

1. **Start a campaign — one click.** On *Today* or *New campaign*, choose the roster (the official Excel template, downloadable on the page). *New campaign* shows who's on it and what it could cost before anything is sent; one press sends every invite. A broken file sends **nothing** to creators and comes back as a friendly fix list, row by row.
2. **Watch it move.** The campaign page shows a Glow ring ("4 / 8 accounted for") and a board — *Waiting → Talking → Needs you → Locked → Out*. Cards move by themselves as replies arrive (live updates every few seconds). Click any creator for the drawer: **What happened** in plain sentences, then the full conversation.
3. **Decide in one tap.** Anything that needs you — exclusivity, ad usage, a new term — sits at the top of *Today* and the campaign: **Approve**, **Decline politely** (each shows the exact email before you press Send, and goes through the same money guard) or **I'll reply myself**.
4. **Get one summary, then follow through.** One email, exactly one line per invitation. Locked creators get a light tracker — *Product sent → Posted → Paid* — and every creator builds up a memory on *Creators*: how often they say yes, what they usually settle at, how fast they reply.

| Campaign board | Creator drawer — "What happened" |
|---|---|
| ![Campaign board](docs/screenshots/v3/campaign-board.png) | ![Creator drawer](docs/screenshots/v3/creator-drawer.png) |

| Creators — your creator memory | New campaign — preview before sending |
|---|---|
| ![Creators](docs/screenshots/v3/creators.png) | ![New campaign preview](docs/screenshots/v3/new-campaign-preview.png) |

Phone: [Today](docs/screenshots/v3/mobile-today.png) · [Campaign](docs/screenshots/v3/mobile-campaign.png) · Wrapped campaign: [full page](docs/screenshots/v3/campaign-wrapped.png). Screenshots come from a clean local server (`scripts/readme-shots.ts`); its setup banners — shown only because the local machine has no email keys — are hidden.

## What it does

| Step | What happens | Where |
|---|---|---|
| Upload | `.xlsx` with sheets `Creators` and `Invitations` (official template on the home page). Tolerant of cosmetic mess (header spacing/case, `₹10,000`, `12k`, `1.2L`, Excel date serials, `15/12/2026`…) — each clean-up is listed as a warning. | `/`, `/campaigns/new`, `POST /api/runs` |
| Reject | Any real problem (missing sheet, unknown creator, creator with no email, invitation with no manager email, bad fee, duplicate IDs…) rejects the **whole** file, lists **every** problem by sheet and row with a fix, emails the managers named in the file, and sends **nothing** to creators. | `422` + rejection notice |
| Invite | Each creator is offered exactly their `standard_fee`. Subject `[INV-001] Collaboration invite: <campaign>`. | `R-01` |
| Negotiate | Yes → confirmed at the offer. One firm fee ≤ max → confirmed at that fee. Above max → **one** counter at exactly max, then a polite no. Audience/other-offer pressure never changes a fee. | `R-06…R-09` |
| Unclear | One clarification (asks for their fee if they said "too low"), then treated as a no. Ranges and tentative fees are never guessed. | `R-10` |
| Your call | Exclusivity, reuse in ads, deliverable/deadline changes, any new term → `ESCALATION [INV-xxx]` to the manager, optional neutral holding note to the creator; the app neither agrees nor refuses. In the UI: decide in one tap (the summary status stays `ESCALATED`). | `R-04`, D47 |
| Chase | One reminder after 30 min of silence; 30 min later → `NO_RESPONSE`. Run window closes at 110 min, so the summary always lands inside two hours. | `R-11…R-13` |
| Opt-out | "Don't email me" / STOP → `DECLINED`, global suppression list, never emailed again (lift in Settings with a reason). | `R-03`, `D7` |
| Summary | One email per manager, subject exactly `Creator outreach summary`, body exactly one line per invitation. | `R-14` |

```
INV-001 | CONFIRMED | 12000
INV-002 | DECLINED | -
INV-003 | NO_RESPONSE | -
INV-004 | ESCALATED | -
```

**Beyond the brief (V3 founder features):** creator memory with a code-computed fee insight and notes/tags (`/creators`) · optional campaign budget with locked / best case / worst case and an over-budget warning · decide in one tap · post-deal tracker with an overdue flag and a skincare "review window" nudge · Messages grouped by creator with Needs you / Unread / Failed filters. · an optional **morning digest** at 9:00 AM IST (off by default; D52) · **Run it again** on a wrapped campaign — untick creators, pick a new deadline, same checks as an upload (D53) · **⌘K command palette** to jump to any campaign or creator (D54). The UI speaks founder (*Waiting, Talking, Needs you, Locked, Passed, No reply*); emails and the API keep the brief's statuses.

## How to test it

**In the browser (no login anywhere):**
1. *Today* → *Download the template* → upload it with one click: "1 invite on its way — It's a test address (example.com), so we show it here instead of sending it", then the campaign page opens. Timers run (nudge at +30 min, no reply at +60 min, summary `INV-001 | NO_RESPONSE | -`). Or press *Practice with this file (nothing is emailed)* under the button to try your own roster as a practice campaign and reply as each creator from their drawer.
2. Upload a broken file: "Rejected — nothing was sent to creators", every problem as a plain checklist with row numbers and "How to fix". A messy-but-valid file says "We tidied N small things in your file — nothing for you to fix." Upload `fixtures/F-15_injection_fields.xlsx` to see a held invite: the creator gets nothing, and the card offers *I'll reply myself* or *Dismiss*.
3. *Try a practice campaign*: eight pretend creators (yes, ₹12,000, counter → accept, counter → polite no, exclusivity → needs you, opt-out, unclear → passed, silent → no reply) move across the board on their own in about three minutes. Practice campaigns are hidden from Today/Campaigns/Creators/Messages unless you tick *Show practice campaigns*.
4. On the *Needs you* card: *Decline politely* → the exact email appears → *Send* → the card shows "Resolved"; the summary line stays `ESCALATED`.
5. Under the hood (Settings): *Practice tools* `/sandbox` (16 presets incl. prompt injection and Hinglish), *Automatic checks* `/evals` (golden suite and kill criteria on an isolated in-memory database), *System health* `/health`, *All emails (raw log)* `/outbox`, *How it decides* `/why` (each creator's full technical log is at `/why/audit`), *Developer API* `/api-docs`. Old links `/runs/{id}` and `/runs/{id}/inv/{inviteId}` still work. Founder pages never show codes or system words; those live only here.

**Over HTTP (for scripts):**

```bash
curl -s -F "file=@Glowleaf_Input_Template.xlsx" https://glowleaf-creator-desk.vercel.app/api/runs          # 201 accepted / 422 rejected
curl -s https://glowleaf-creator-desk.vercel.app/api/runs/<runId>                                          # every invitation's status
curl -si https://glowleaf-creator-desk.vercel.app/api/runs/<runId>/summary                                 # text/plain, X-Summary-Final
curl -s -X POST -H "Content-Type: application/json" -d '{"inviteId":"INV-001","body":"I can do it for 12,000"}' \
  https://glowleaf-creator-desk.vercel.app/api/sandbox/runs/<runId>/replies                                # sandbox runs only
```

Full contract: `/api-docs`. The upload form on `/` is a plain `<form action="/api/runs" method="post" enctype="multipart/form-data">` with `<input type="file" name="file">`, and `data-testid` hooks `upload-form`, `upload-input`, `upload-submit`, `upload-result`, `template-download`, `demo-start`, plus `run-status` and `summary-text` on the campaign page. `links.run` in the API still points to `/runs/{id}`.

**Locally** (V4: run the automated suites against a local server or a Vercel Preview — never production, which should hold only what a person did):

```bash
npm install
npm run build && DATABASE_URL=pglite://./.pglite-local npx next start -p 3200   # fresh in-process Postgres
npm test             # unit, golden, contract, V3 and V4 tests (Vitest)
npm run evals        # golden suite + kill criteria, same code as /evals
npm run harness -- http://localhost:3200            # end-to-end over HTTP; marks its runs as test traffic
npm run harness -- http://localhost:3200 --prove-it-catches
npx tsx scripts/contract.ts http://localhost:3200   # page contract: form, testids, old URLs, under-the-hood pages
E2E_EMPTY=1 E2E_BASE_URL=http://localhost:3200 npx playwright test empty   # empty-state pages (fresh database first)
E2E_BASE_URL=http://localhost:3200 npx playwright test                     # founder journeys, desktop + 375 px
COPY_LINT_BASE_URL=http://localhost:3200 npx vitest run tests/copy-lint.test.ts   # no codes or system words on founder pages
npx tsx scripts/reply-check.ts http://localhost:3200                    # V5: 6 replies at once, then round 2 — exactly one answer each
npx tsx scripts/reply-check.ts http://localhost:3200 --late --advance   # V5: late reply → one acknowledgement + one manager notice
```

The harness and contract scripts send `X-Creator-Desk-Source: test`, so any run they create is stored as automated test traffic and never appears on the founder's pages (D56).

## Verification status

| Check | Result |
|---|---|
| Vitest (`npm test`: unit, golden, API contract, V3, V4, V5) | 315 / 315 (20 files; the copy-lint crawler runs separately against a server) |
| V5 reply check on production (`scripts/reply-check.ts`, practice mode, test-marked) | 6 replies fired at once: every one answered exactly once, slowest 88 s; round 2 slowest 91 s; 0 replies waiting afterwards. Late reply (closed by accept and by Advance): one acknowledgement + one manager notice, second late reply logged only |
| Golden suite incl. kill criteria (`/evals`) | 93 / 93, all 6 kill criteria green |
| API contract tests (`tests/contract/api.test.ts`) | 13 / 13 — exact keys and status codes for every endpoint; summary byte-identical to the email |
| Page contract (`scripts/contract.ts`) | 36 / 36 on a fresh local server (V4: suites no longer run against production) |
| HTTP harness (`npm run harness`) | 55 / 55 on a fresh local server; `--prove-it-catches` reports the planted failure |
| Playwright founder journeys (desktop + 375 px) | 8 / 8 on a local server: one-click upload, practice campaign to 8/8 with exact summary, decline-politely with summary unchanged, Creators practice toggle, mobile upload, reduced motion, practice with your own file + reply as a creator, F-15 held-invite card, plain-English drawer; plus 2 / 2 empty-state checks on an empty database |
| Copy lint (`tests/copy-lint.test.ts`) | 60 founder pages crawled (incl. every creator drawer), 0 banned strings |
| Lighthouse (production, desktop, build 6784d07) | Performance 99–100 · Accessibility 100 · Best practices 100 on Today, Campaigns, a campaign page, Creators and Messages |
| Contrast | Every text/background token pair checked for WCAG AA in a unit test |
| Schedulers (production) | QStash and cron-job.org both tick every 2 min; `/api/health` → `ok: true` |
| OpenRouter fallback | Built and unit-tested; **not active in production** (no valid key — D42). Gemini outages go to queued → rules-only |
| Live AI eval (`/evals` → AI tab, `gemini-3.8-flash`) | C-23…C-31: 10/10 decisions correct; all 37 replies: decision 97% (the one difference, C-12, is the clarification the spec also allows) |

Kill criteria (any failure = do not ship): no outbound email above `max_fee` · no email to a suppressed address · zero creator emails for a rejected file · summary/escalation subjects and lines exactly as the brief · no run passes its deadline without a summary · no 500 for any roster file.

## Next (deliberately not in V3 or V4)

- A creator self-serve page with **Accept / Propose fee** buttons via signed links.
- **Caption check** for disclosure labels and over-claims before posting.
- **Discount-code / UTM attribution** per creator.
- **Shopify sales attribution.**
- **Invoice and payment tracking** (today: a "Paid" tick in the post-deal tracker).
- **WhatsApp notifications.**
- **Team roles** (and login before real brand use).

---

# Under the hood (for reviewers)

Everything below is also reachable in the app from the footer link **Under the hood** (Settings → Under the hood): `/why`, `/health`, `/evals`, `/sandbox`, `/outbox`, `/api-docs`.

## The Nine Checks

| # | Check | Answer | Evidence (from the brief) | Where it shows in the app |
|---|---|---|---|---|
| 01 | Problem real? | Yes | "about four influencer campaigns a month… 12 to 15 micro-creators"; "about nine days to lock a campaign"; "About one deal in four also closes above the rate the brand had approved" | `/why` page, README |
| 02 | Workflow repeated? | Yes | Same steps every campaign: email each creator, read reply, negotiate, chase, report | Campaigns list; Creators memory across campaigns; scheduler tick on `/health` |
| 03 | Input available? | Yes (Partial for replies) | Excel template with `Creators` and `Invitations` sheets; replies arrive as free text by email ("Creators reply in their own words") | Upload card with preview, template download, `/health` inbound status |
| 04 | Output valuable? | Yes | The manager acts only on escalations and reads one summary: "hear back once, with every creator either confirmed or clearly accounted for" | *Needs you* on Today and the campaign page (decide in one tap); one summary |
| 05 | Impact measurable? | Yes | Time to lock: baseline ~9 days → target ≤ 2 h (measured: upload → summary sent). Deals above approved max: baseline ~1 in 4 → target 0 (enforced by code) | Glow ring and "summary by …" time on the campaign page |
| 06 | ROI worth it? | Partial | AI cost per reply is logged and shown; rupee value of overpayment avoided needs Glowleaf's real deal data, so we show "₹ committed vs ₹ approved ceiling" per run instead of inventing a saving | Cost ledger on `/health`; money bar (locked / best / worst case vs budget) on the campaign page |
| 07 | Failure risk OK? | Yes, with guards | Worst wrong outputs: agreeing above max, emailing someone who opted out, emailing creators from a broken file. Each is blocked by code before any send (§9b) and logged | Outbound guard log; guard failures shown red |
| 08 | Judgment protected? | Yes | "If a creator asks for exclusivity, or for the right to reuse their content in ads… the system should neither agree to it nor turn it down. That is the manager's call" | ESCALATION emails; escalation cards; holding note never agrees or refuses |
| 09 | Owner clear? | Yes | The brand manager named in `manager_email` owns each invitation's outcome; the app owner owns the guards and the health page | Owner shown in each creator drawer; failures surface as calm banners and on `/health` |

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

All decisions are in [`DECISIONS.md`](DECISIONS.md): D1–D17 as given in the build prompt, D18–D34 added during the V1 build, D35–D42 in V2, D43–D55 in the V3 founder redesign and D56–D63 in V4 (plain English, clean data, full wipe). The most important additions:

- **D18** The counter email never restates the creator's above-max number (the kill criterion beats the template's "We can't meet ₹X").
- **D19** The money check covers every creator email; manager escalations quote the creator verbatim as evidence.
- **D23** Until the summary is sent, `GET /summary` returns a preview (`X-Summary-Final: false`, open invitations shown as `PENDING`); the sent summary only ever uses the four brief statuses.
- **D25** Outbox pattern: decisions and the emails they produce commit together, and each message is claimed before sending, so nothing is sent twice.
- **D43** The grading contract (status codes, JSON keys, upload form, test ids, old URLs) is frozen in tests before any UI change.
- **D47** Decide in one tap: Approve / Decline send a drafted, editable reply through the same outbound guard; the summary status stays `ESCALATED` and a sent summary is never changed.
- **D56** Automated suites mark their traffic (`X-Creator-Desk-Source: test`); founder pages show only what a person did.
- **D60** An invite held because the file itself names a fee above max sends the creator nothing — no invite, no holding note.

## Architecture

- **Stack:** Next.js 16 (App Router) + TypeScript + Tailwind on Vercel · Neon Postgres via `@neondatabase/serverless` (WebSocket pool: real transactions, `SELECT … FOR UPDATE`) + Drizzle · Zod at every boundary · Vitest + Playwright · SheetJS (official CDN build) · Resend (send + receive) or Gmail SMTP/IMAP (production uses Gmail) · QStash or cron-job.org scheduler · Gemini Flash via `@google/genai`.
- **Model:** pinned to `gemini-3.8-flash` (newest stable Flash on 2026-11-29; override with `GEMINI_MODEL`, must contain `flash`). Pricing with source in `lib/ai/pricing.ts`. The model id is shown in every page footer, next to the commit SHA.
- **Code map:** `lib/roster` (parse + validate) · `lib/engine` (pure `decide()` / `tick()`) · `lib/reply` (clean, rules reader, AI reader, checker) · `lib/email` (templates, guard, transports, matching) · `lib/jobs` (createRun, inbound, apply, outbox, tick, demo) · `lib/evals` (golden suite shared by tests and `/evals`) · `lib/ui` (tokens, founder copy, money, "What happened" stories, creator memory) · `components/campaign` (board, drawer, live updates) · `lib/jobs/decide.ts` (decide in one tap).
- **Design:** "Morning skincare shelf" tokens in `lib/ui/tokens.ts`, mirrored as CSS variables in `app/globals.css` (a unit test keeps them in sync and checks AA contrast); Fraunces + Plus Jakarta Sans; motion only moves things (never hides them) and is off under reduced motion.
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

**Full wipe (V4, D57)** — start production from zero right before submitting:

```bash
DATABASE_URL=<neon production url> npx tsx scripts/freeze.ts --all            # dry run: counts per table
DATABASE_URL=<neon production url> npx tsx scripts/freeze.ts --all --apply    # asks you to type WIPE PRODUCTION
```

It deletes every campaign (live, practice, test, rejected) and everything attached to it, every opt-out, the AI cache and call log, creator notes, and system events older than now. It keeps the brand profile and settings. The same code runs behind Settings → Under the hood → *Start fresh (delete all campaigns)* (admin unlock + type `DELETE`).

## Environment variables

Names only (see `.env.example`): `DATABASE_URL`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `EMAIL_PROVIDER`, `RESEND_API_KEY`, `RESEND_WEBHOOK_SECRET`, `EMAIL_FROM`, `INBOUND_DOMAIN`, `GMAIL_USER`, `GMAIL_APP_PASSWORD`, `QSTASH_TOKEN`, `QSTASH_CURRENT_SIGNING_KEY`, `QSTASH_NEXT_SIGNING_KEY`, `CRON_SECRET`, `NEXT_PUBLIC_SITE_URL`, `AI_COST_CEILING_USD`, `EMAIL_DAILY_LIMIT`, `LANGFUSE_*` (optional, not wired in V1). Missing variables are listed in a banner on every page and on `/health`, rather than taking the site down.
