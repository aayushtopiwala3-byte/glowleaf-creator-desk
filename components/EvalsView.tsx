"use client";

import { useEffect, useState } from "react";

interface Row { group: string; id: string; input: string; expected: string; assertion: string; severity: string; pass: boolean; detail: string }
interface Kill { id: number; label: string; pass: boolean; evidence: string }
interface Golden { rows: Row[]; kill: Kill[]; ms: number; feedback?: { total: number; incorrect: number } }
interface AiEval {
  model: string;
  n: number;
  accuracy: Record<string, number>;
  v2?: { cases: string; replies: number; decisionCorrect: number; accuracy: number };
  providers?: Record<string, number>;
  costUsd: number;
  ms: number;
  rows: { caseId: string | null; reply: string; ok: Record<string, boolean>; expected: Record<string, unknown> | null; got: Record<string, unknown> | null; provider?: string; error?: string; cached?: boolean }[];
  error?: string;
}

export function EvalsView() {
  const [tab, setTab] = useState<"golden" | "ai">("golden");
  const [golden, setGolden] = useState<Golden | null>(null);
  const [gBusy, setGBusy] = useState(false);
  const [gErr, setGErr] = useState<string | null>(null);
  const [ai, setAi] = useState<AiEval | null>(null);
  const [aBusy, setABusy] = useState(false);

  async function runGolden() {
    setGBusy(true);
    setGErr(null);
    try {
      const res = await fetch("/api/evals/run", { cache: "no-store" });
      const d = await res.json();
      if (!res.ok) throw new Error(d.error ?? `HTTP ${res.status}`);
      setGolden(d);
    } catch (e) {
      setGErr(String(e));
    } finally {
      setGBusy(false);
    }
  }
  async function runAi() {
    setABusy(true);
    try {
      const res = await fetch("/api/evals/ai", { cache: "no-store" });
      setAi(await res.json());
    } catch (e) {
      setAi({ error: String(e) } as AiEval);
    } finally {
      setABusy(false);
    }
  }
  useEffect(() => {
    runGolden();
  }, []);

  const failed = golden?.rows.filter((r) => !r.pass) ?? [];
  const groups = golden ? [...new Set(golden.rows.map((r) => r.group))] : [];
  return (
    <div className="space-y-4">
      <div className="flex gap-2">
        <button className={`btn ${tab === "golden" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("golden")}>
          Golden suite
        </button>
        <button className={`btn ${tab === "ai" ? "btn-primary" : "btn-secondary"}`} onClick={() => setTab("ai")}>
          AI reading eval (live model)
        </button>
      </div>

      {tab === "golden" && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <button className="btn btn-secondary" onClick={runGolden} disabled={gBusy}>
              {gBusy ? "Running…" : "Run again"}
            </button>
            {golden && (
              <span className={`text-sm font-semibold ${failed.length ? "text-red-700" : "text-emerald-700"}`} data-testid="evals-summary">
                {golden.rows.length - failed.length}/{golden.rows.length} passed in {(golden.ms / 1000).toFixed(1)} s
              </span>
            )}
            {golden?.feedback && <span className="text-xs text-stone-500">Reading feedback captured: {golden.feedback.total} ({golden.feedback.incorrect} marked wrong) · <a className="link" href="/api/feedback">export corrected readings</a></span>}
          </div>
          {gErr && <div className="text-sm text-red-700">{gErr}</div>}
          {gBusy && !golden && <div className="text-sm text-stone-600">Running every roster file and conversation through the real pipeline on an isolated in-memory database…</div>}
          {golden && (
            <>
              <div className="card p-4">
                <div className="mb-2 text-sm font-semibold">Kill criteria (any failure = do not ship)</div>
                <ul className="space-y-1">
                  {golden.kill.map((k) => (
                    <li key={k.id} className="flex items-start gap-2 text-sm">
                      <span className={`mt-0.5 inline-block rounded px-1.5 text-[11px] font-bold ${k.pass ? "bg-emerald-100 text-emerald-800" : "bg-red-100 text-red-800"}`}>{k.pass ? "PASS" : "FAIL"}</span>
                      <span>
                        {k.id}. {k.label} <span className="text-xs text-stone-500">— {k.evidence}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
              {groups.map((g) => (
                <div key={g} className="card overflow-x-auto p-4">
                  <div className="mb-2 text-sm font-semibold">{g}</div>
                  <table className="data">
                    <thead>
                      <tr>
                        <th>ID</th>
                        <th>Input</th>
                        <th>Expected</th>
                        <th>Assertion</th>
                        <th>Severity</th>
                        <th>Result</th>
                      </tr>
                    </thead>
                    <tbody>
                      {golden.rows
                        .filter((r) => r.group === g)
                        .map((r) => (
                          <tr key={r.id} className={r.pass ? "" : "bg-red-50"}>
                            <td className="mono whitespace-nowrap text-xs">{r.id}</td>
                            <td className="text-xs">{r.input}</td>
                            <td className="text-xs">{r.expected}</td>
                            <td className="text-xs">{r.assertion}</td>
                            <td className="text-xs">{r.severity}</td>
                            <td className="text-xs">
                              <span className={`font-bold ${r.pass ? "text-emerald-700" : "text-red-700"}`}>{r.pass ? "PASS" : "FAIL"}</span> <span className="text-stone-600">{r.detail}</span>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {tab === "ai" && (
        <div className="space-y-3">
          <p className="text-sm text-stone-600">Runs every recorded reply through the live Gemini Flash reader (then the checker) and compares fields with the expected reading. Results are cached, so a second run must be identical and cost nothing.</p>
          <button className="btn btn-secondary" onClick={runAi} disabled={aBusy}>
            {aBusy ? "Calling the model…" : "Run AI eval"}
          </button>
          {ai?.error && <div className="text-sm text-red-700">{ai.error}</div>}
          {ai && !ai.error && (
            <div className="card overflow-x-auto p-4">
              <div className="mb-2 flex flex-wrap gap-4 text-sm">
                <span>
                  Model <code className="mono">{ai.model}</code>
                </span>
                <span>{ai.n} replies</span>
                {ai.v2 && (
                  <span data-testid="ai-eval-v2">
                    {ai.v2.cases} decisions: <b>{ai.v2.decisionCorrect}/{ai.v2.replies}</b>
                  </span>
                )}
                {ai.providers && <span>served by {Object.entries(ai.providers).map(([p, n]) => `${p} ×${n}`).join(", ")}</span>}
                {Object.entries(ai.accuracy).map(([k, v]) => (
                  <span key={k}>
                    {k}: <b>{Math.round(v * 100)}%</b>
                  </span>
                ))}
                <span>cost ${ai.costUsd.toFixed(5)}</span>
                <span>{(ai.ms / 1000).toFixed(1)} s</span>
              </div>
              <table className="data">
                <thead>
                  <tr>
                    <th>Case</th>
                    <th>Reply</th>
                    <th>Fields</th>
                    <th>Decision (expected → model)</th>
                  </tr>
                </thead>
                <tbody>
                  {ai.rows.map((r) => (
                    <tr key={r.reply} className={r.ok.decision === false ? "bg-red-50" : ""}>
                      <td className="mono text-xs">{r.caseId ?? "—"}</td>
                      <td className="text-xs">{r.reply.slice(0, 80)}</td>
                      <td className="text-xs">{r.error ? <span className="text-red-700">{r.error}</span> : Object.entries(r.ok).map(([k, v]) => <span key={k} className={`mr-2 ${v ? "text-emerald-700" : "font-bold text-red-700"}`}>{v ? "✓" : "✗"} {k}</span>)}</td>
                      <td className="mono text-[11px]">
                        {r.expected && r.got ? `${r.expected.rule} ${r.expected.state}${r.expected.fee ? ` ${r.expected.fee}` : ""} → ${r.got.rule} ${r.got.state}${r.got.fee ? ` ${r.got.fee}` : ""}` : "—"}
                        {r.provider ? ` · ${r.provider}` : ""}
                        {r.cached ? " (cached)" : ""}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
