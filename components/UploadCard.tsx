"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { IssueList, type IssueView } from "./IssueList";

interface Result {
  accepted: boolean;
  message: string;
  runId?: string;
  invitesSent?: number;
  errors?: IssueView[];
  warnings?: IssueView[];
  managerNotified?: { email: string; delivery: string }[];
  managerNotice?: string | null;
  error?: string;
  errorId?: string;
}

export function UploadCard() {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [fileName, setFileName] = useState<string>("");
  const [drag, setDrag] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const f = fd.get("file");
    if (!(f instanceof File) || f.size === 0 && !f.name) {
      setResult({ accepted: false, message: "Rejected — nothing was sent to creators", errors: [{ code: "V-01", level: "ERROR", sheet: "File", row: null, field: "file", value: null, message: "No file was chosen.", fix: "Choose the roster .xlsx first." }] });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const res = await fetch("/api/runs", { method: "POST", body: fd, headers: { Accept: "application/json" } });
      const data = (await res.json()) as Result;
      if (res.status >= 500) setResult({ accepted: false, message: `Server error (id ${data.errorId}). Nothing was sent to creators.`, error: data.error });
      else setResult(data);
      if (data.accepted && data.runId) setTimeout(() => router.push(`/runs/${data.runId}?uploaded=1`), 1500);
    } catch (err) {
      setResult({ accepted: false, message: "Upload failed — the server could not be reached. Nothing was sent to creators.", error: String(err) });
    } finally {
      setBusy(false);
    }
  }

  function onDrop(e: React.DragEvent) {
    e.preventDefault();
    setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (f && inputRef.current) {
      const dt = new DataTransfer();
      dt.items.add(f);
      inputRef.current.files = dt.files;
      setFileName(f.name);
    }
  }

  return (
    <div>
      <form action="/api/runs" method="post" encType="multipart/form-data" onSubmit={onSubmit} data-testid="upload-form">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={onDrop}
          className={`block cursor-pointer rounded-xl border-2 border-dashed px-4 py-7 text-center transition ${drag ? "border-leaf-600 bg-leaf-50" : "border-stone-300 bg-stone-50 hover:bg-stone-100"}`}
        >
          <div className="text-sm font-semibold text-stone-800">Drop the roster here, or choose a file</div>
          <div className="mt-1 text-xs text-stone-500">Excel workbook with sheets “Creators” and “Invitations” · max 5 MB · 500 invitations</div>
          <input
            ref={inputRef}
            type="file"
            name="file"
            accept=".xlsx,.xls"
            data-testid="upload-input"
            className="mx-auto mt-3 block text-sm"
            onChange={(e) => setFileName(e.target.files?.[0]?.name ?? "")}
          />
          {fileName && <div className="mt-2 text-xs text-stone-600">Selected: {fileName}</div>}
        </label>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <button type="submit" className="btn btn-primary" disabled={busy} data-testid="upload-submit">
            {busy ? "Checking the file…" : "Upload and start outreach"}
          </button>
          <span className="text-xs text-stone-500">If anything in the file is wrong, nothing is sent to creators.</span>
        </div>
      </form>

      {result && (
        <div data-testid="upload-result" data-accepted={result.accepted ? "true" : "false"} className={`mt-4 rounded-lg border p-3 ${result.accepted ? "border-emerald-300 bg-emerald-50" : "border-red-300 bg-red-50"}`}>
          <div className={`text-base font-semibold ${result.accepted ? "text-emerald-900" : "text-red-900"}`}>{result.message}</div>
          {result.error && <div className="mt-1 text-sm text-red-800">{result.error}</div>}
          {!result.accepted && result.errors && result.errors.length > 0 && (
            <div className="mt-2">
              <div className="text-sm text-red-900">
                {result.errors.length} problem{result.errors.length === 1 ? "" : "s"} found. Fix them and upload again.
              </div>
              <div className="mt-1 text-sm text-red-900">
                {result.managerNotified && result.managerNotified.length > 0
                  ? `Rejection notice emailed to: ${result.managerNotified.map((m) => `${m.email} (${m.delivery})`).join(", ")}.`
                  : result.managerNotice ?? "No valid manager email in the file — shown here only."}
              </div>
              <div className="mt-3">
                <IssueList issues={result.errors} />
              </div>
            </div>
          )}
          {result.accepted && (
            <div className="mt-1 text-sm text-emerald-900">
              Opening the run page…{" "}
              {result.runId && (
                <a className="link" href={`/runs/${result.runId}`}>
                  open now
                </a>
              )}
            </div>
          )}
          {result.warnings && result.warnings.length > 0 && (
            <details className="mt-3" open={result.accepted}>
              <summary className="cursor-pointer text-sm font-semibold text-stone-800">{result.warnings.length} warning{result.warnings.length === 1 ? "" : "s"} (auto-cleaned, nothing blocked)</summary>
              <div className="mt-2">
                <IssueList issues={result.warnings} />
              </div>
            </details>
          )}
        </div>
      )}
    </div>
  );
}
