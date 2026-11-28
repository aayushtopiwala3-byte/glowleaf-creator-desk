// Static content shared by /why and README: the Nine Checks, The Cut, and the components map.

export const NINE_CHECKS = [
  { n: "01", check: "Problem real?", answer: "Yes", evidence: "“about four influencer campaigns a month… 12 to 15 micro-creators”; “about nine days to lock a campaign”; “About one deal in four also closes above the rate the brand had approved”", where: "/why page, README" },
  { n: "02", check: "Workflow repeated?", answer: "Yes", evidence: "Same steps every campaign: email each creator, read reply, negotiate, chase, report", where: "Run history on /; scheduler tick on /health" },
  { n: "03", check: "Input available?", answer: "Yes (Partial for replies)", evidence: "Excel template with Creators and Invitations sheets; replies arrive as free text by email (“Creators reply in their own words”)", where: "Upload card, template download, /health inbound status" },
  { n: "04", check: "Output valuable?", answer: "Yes", evidence: "The manager acts only on escalations and reads one summary: “hear back once, with every creator either confirmed or clearly accounted for”", where: "“Do this now” block on the run page" },
  { n: "05", check: "Impact measurable?", answer: "Yes", evidence: "Time to lock: baseline ~9 days → target ≤ 2 h (measured: upload → summary sent). Deals above approved max: baseline ~1 in 4 → target 0 (enforced by code)", where: "Impact strip on the run page" },
  { n: "06", check: "ROI worth it?", answer: "Partial", evidence: "AI cost per reply is logged and shown; rupee value of overpayment avoided needs Glowleaf's real deal data, so we show “₹ committed vs ₹ approved ceiling” per run instead of inventing a saving", where: "Cost ledger on /health; money strip on run page" },
  { n: "07", check: "Failure risk OK?", answer: "Yes, with guards", evidence: "Worst wrong outputs: agreeing above max, emailing someone who opted out, emailing creators from a broken file. Each is blocked by code before any send (outbound guard) and logged", where: "Outbound guard log; guard failures shown red" },
  { n: "08", check: "Judgment protected?", answer: "Yes", evidence: "“If a creator asks for exclusivity, or for the right to reuse their content in ads… the system should neither agree to it nor turn it down. That is the manager's call”", where: "ESCALATION emails; escalation cards; holding note never agrees or refuses" },
  { n: "09", check: "Owner clear?", answer: "Yes", evidence: "The brand manager named in manager_email owns each invitation's outcome; the app owner owns the guards and the health page", where: "Owner shown on each invitation; failures surface on /health" },
];

export const THE_CUT = [
  { title: "No AI-written emails.", body: "Templates only; money terms must be exact and auditable." },
  { title: "No autonomous negotiation agent.", body: "The policy is fully specified; code enforces it; AI only reads." },
  { title: "No decision on exclusivity, usage rights or other new terms.", body: "Escalated to the manager, by design." },
  { title: "No creator scraping or enrichment", body: "(Instagram stats, Hunter, follower checks). Emails are given, and audience claims must not change the fee by policy; scraping would add personal data and cost for no decision value." },
  { title: "No WhatsApp/DMs.", body: "“Creators are reachable by email only.”" },
  { title: "No login (for now).", body: "Required for the test; sandbox endpoints are limited to sandbox runs and webhooks/cron are signed. Auth comes before real brand use." },
  { title: "No contracts or payments.", body: "Out of scope for locking a campaign." },
];

export const STAGES = ["Trigger", "Input", "Context", "Processing", "AI", "Output"] as const;

export const GRID: { actor: string; role: string; kind: "human" | "code" | "ai" | "service"; cells: Partial<Record<(typeof STAGES)[number], string>> }[] = [
  { actor: "Brand manager", role: "uploads, decides escalations", kind: "human", cells: { Trigger: "① Uploads the campaign roster (.xlsx)", Output: "⑫ HUMAN REVIEW GATE: reads ESCALATION [INV-x], decides exclusivity / usage / new terms · ⑬ reads one “Creator outreach summary”" } },
  { actor: "Web app", role: "Next.js on Vercel", kind: "service", cells: { Input: "② POST /api/runs receives the file (UI or API)", Output: "Run board, Do this now, Why panel, /evals, /health" } },
  { actor: "Roster validator", role: "code", kind: "code", cells: { Processing: "③ Parse + validate (V-01…V-30). Any error → reject whole file, notify manager, 0 creator emails" } },
  { actor: "Scheduler", role: "QStash / cron tick", kind: "service", cells: { Trigger: "Tick every 2 min (+ piggyback on page loads): reminders, no-response, deadline sweep, summaries" } },
  { actor: "Email service", role: "Resend in/out", kind: "service", cells: { Input: "⑥ Inbound webhook → fetch the reply; matched by Reply-To token / thread / subject", Output: "⑪ Sends invite, counter, clarification, reminder, confirmation, polite no, holding note, escalation, summary" } },
  { actor: "Creator", role: "replies by email", kind: "human", cells: { Trigger: "⑤ Replies in their own words", Output: "Receives ④ invite and at most one counter, one clarification, one reminder, one closing email" } },
  { actor: "Reply cleaner + rules reader", role: "code", kind: "code", cells: { Processing: "⑦ Strip quoted history & signatures; rules flag opt-out, auto-reply, exclusivity/usage keywords" } },
  { actor: "Gemini Flash", role: "reads replies", kind: "ai", cells: { Context: "Given as data: current offer, deliverables, deadline, campaign, what we last asked", AI: "⑧ Extracts facts only → JSON (intent, fees + quotes, extra asks, opt-out, confidence). Decides nothing" } },
  { actor: "Checker", role: "code verifies quotes and amounts", kind: "code", cells: { Processing: "⑨ Every quote must appear verbatim; every amount re-parsed by code; rules can only add opt-out/escalation" } },
  { actor: "Decision engine", role: "code", kind: "code", cells: { Processing: "⑩ Pure rules R-02…R-13: confirm ≤ max, counter once at max, polite no, clarify once, escalate, opt-out" } },
  { actor: "Outbound guard", role: "code", kind: "code", cells: { Processing: "Before every send: no amount > max, not suppressed, not terminal, exact subjects, holding note neutral, cap 6 → block = escalate" } },
  { actor: "Postgres", role: "state, audit, costs", kind: "service", cells: { Context: "Roster snapshot, invitation state & flags, suppression list, AI cache; audit log + cost ledger" } },
];

export const MERMAID = `flowchart LR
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
`;
