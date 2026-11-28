import { siteUrl } from "@/lib/env";
import { Card } from "@/components/ui";

export const dynamic = "force-dynamic";

function Endpoint({ method, path, children }: { method: string; path: string; children: React.ReactNode }) {
  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <code className={`mono rounded px-1.5 py-0.5 text-xs font-bold text-white ${method === "GET" ? "bg-sky-700" : "bg-leaf-700"}`}>{method}</code>
          <code className="mono text-sm">{path}</code>
        </span>
      }
    >
      <div className="space-y-2 text-sm text-stone-700">{children}</div>
    </Card>
  );
}

function Code({ children }: { children: string }) {
  return <pre className="mono overflow-x-auto rounded-lg bg-stone-900 p-3 text-xs text-stone-100">{children}</pre>;
}

export default function ApiDocs() {
  const base = siteUrl();
  return (
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-semibold">API</h1>
        <p className="text-sm text-stone-600">Everything the UI does is available over HTTP. No login. Times are UTC ISO-8601 in JSON; the UI shows IST.</p>
      </div>
      <Endpoint method="POST" path="/api/runs">
        <p>Upload a roster (multipart field <code className="mono">file</code>; optional <code className="mono">mode=sandbox</code>). Validates, creates the run, sends invites. <b>201</b> accepted · <b>422</b> rejected with every error · never 500 for user input.</p>
        <Code>{`curl -s -F "file=@Glowleaf_Input_Template.xlsx" ${base}/api/runs`}</Code>
        <Code>{`201 {
  "runId": "…", "status": "ACTIVE", "accepted": true, "invitesSent": 1,
  "message": "Accepted — 1 invitation sent",
  "invitations": [{ "inviteId": "INV-001", "creatorEmail": "riya.kapoor@example.com", "status": "INVITED" }],
  "warnings": [], "links": { "run": "/runs/…", "status": "/api/runs/…", "summary": "/api/runs/…/summary" }
}

422 {
  "accepted": false, "status": "REJECTED", "creatorsContacted": 0,
  "message": "Rejected — nothing was sent to creators",
  "managerNotified": [{ "email": "manager@example.com", "delivery": "simulated (reserved test domain)" }],
  "errors": [{ "code": "V-22", "level": "ERROR", "sheet": "Invitations", "row": 4, "field": "creator_id",
               "value": "C999", "message": "Invitation INV-003 is for creator C999, who is not in the Creators sheet.",
               "fix": "Add creator C999 to the Creators sheet, or correct the creator_id." }],
  "warnings": []
}`}</Code>
      </Endpoint>
      <Endpoint method="GET" path="/api/runs/{runId}">
        <p>Run + every invitation&apos;s current status (CONFIRMED · DECLINED · NO_RESPONSE · ESCALATED, or PENDING while in progress), agreed fee, flags, next timer, counts and the current summary text. Also advances timers (throttled).</p>
        <Code>{`curl -s ${base}/api/runs/<runId>`}</Code>
      </Endpoint>
      <Endpoint method="GET" path="/api/runs/{runId}/summary">
        <p><code className="mono">text/plain</code>: exactly the summary email body, one line per invitation in sheet order. Header <code className="mono">X-Summary-Final: true</code> once sent; <code className="mono">false</code> = current preview. <code className="mono">?manager=&lt;email&gt;</code> returns that manager&apos;s summary when invitations name several managers. A rejected run returns 409.</p>
        <Code>{`curl -si ${base}/api/runs/<runId>/summary

X-Summary-Final: true

INV-001 | CONFIRMED | 12000
INV-002 | DECLINED | -
INV-003 | NO_RESPONSE | -
INV-004 | ESCALATED | -`}</Code>
      </Endpoint>
      <Endpoint method="POST" path="/api/sandbox/runs/{runId}/replies">
        <p>Inject a creator reply into a <b>sandbox</b> run (403 for live runs). Same pipeline as a real email.</p>
        <Code>{`curl -s -X POST -H "Content-Type: application/json" \\
  -d '{"inviteId":"INV-001","body":"I can do it for 12,000"}' \\
  ${base}/api/sandbox/runs/<runId>/replies`}</Code>
      </Endpoint>
      <Endpoint method="POST" path="/api/sandbox/runs/{runId}/advance">
        <p>Move a sandbox run&apos;s clock forward (default 5 minutes) and tick it.</p>
        <Code>{`curl -s -X POST -H "Content-Type: application/json" -d '{"minutes":5}' ${base}/api/sandbox/runs/<runId>/advance`}</Code>
      </Endpoint>
      <Endpoint method="POST" path="/api/demo">
        <p>Create the 8-creator demo sandbox campaign. Optional JSON <code className="mono">{`{"summaryEmail":"you@domain.com"}`}</code>.</p>
      </Endpoint>
      <Endpoint method="POST" path="/api/cron/tick">
        <p>Scheduler entry: <code className="mono">Authorization: Bearer $CRON_SECRET</code> or a QStash signature. Runs inbound polling (Gmail), queued AI retries, timers, deadline sweep, summaries. Idempotent.</p>
      </Endpoint>
      <Endpoint method="POST" path="/api/inbound/resend">
        <p>Resend webhook (<code className="mono">email.received</code>, <code className="mono">email.bounced</code>, <code className="mono">email.delivered</code>), Svix-signed.</p>
      </Endpoint>
      <Endpoint method="GET" path="/api/evals/run · /api/health · /api/runs">
        <p>Live golden suite (JSON), health snapshot, recent runs.</p>
      </Endpoint>
    </div>
  );
}
