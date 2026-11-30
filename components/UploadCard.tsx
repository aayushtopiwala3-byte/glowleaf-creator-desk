"use client";

// One-click upload (V3 §0.1-3): choosing a file and pressing the button sends the invites. No mandatory
// review step. With `withPreview`, a side-effect-free preview appears as soon as a file is chosen.
// The form also works without JavaScript (plain multipart POST to /api/runs).

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { IssueList, TidyUpList, type IssueView } from "./IssueList";
import { invitesHeadline, plainFields, PRACTICE_NOTE, PRACTICE_UPLOAD, TEST_ADDRESS_NOTE, TEST_ADDRESSES_NOTE } from "@/lib/copy";
import { isReservedDomain } from "@/lib/email/reserved";
import { IconCheck, IconUpload } from "./icons";

interface Result {
  accepted: boolean;
  message: string;
  runId?: string;
  invitesSent?: number;
  invitations?: { creatorEmail: string; status: string }[];
  mode?: string;
  deadlineAt?: string;
  errors?: IssueView[];
  warnings?: IssueView[];
  managerNotified?: { email: string; delivery: string }[];
  managerNotice?: string | null;
  error?: string;
  errorId?: string;
}

interface Preview {
  ok: boolean;
  creators?: number;
  invites?: number;
  optedOut?: number;
  name?: string;
  campaigns?: string[];
  deadlines?: string[];
  totals?: { atStandard: number; atMax: number };
  practiceOnly?: boolean;
  problems?: { code: string; where: string; message: string; fix: string }[];
  warnings?: { code: string; where: string; message: string }[];
  error?: string;
}

const inr = (n: number) => `₹${new Intl.NumberFormat("en-IN").format(n)}`;
const ist = (d: Date) => new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true }).format(d).replace("am", "AM").replace("pm", "PM");

export function UploadCard({ withPreview = false, autoOpen = true }: { withPreview?: boolean; autoOpen?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const [times, setTimes] = useState<{ nudge: string; summary: string } | null>(null);
  const [fileName, setFileName] = useState("");
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  async function runPreview(file: File | undefined) {
    setPreview(null);
    setResult(null);
    if (!withPreview || !file) return;
    setPreviewing(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/runs/preview", { method: "POST", body: fd });
      setPreview(res.ok ? ((await res.json()) as Preview) : null);
    } catch {
      setPreview(null); // the upload button still works
    } finally {
      setPreviewing(false);
    }
  }

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    // V4 §4: the secondary "Practice with this file" button posts the same file with mode=sandbox.
    const submitter = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
    if (submitter?.name === "mode" && submitter.value === "sandbox") fd.set("mode", "sandbox");
    const f = fd.get("file");
    if (!(f instanceof File) || (f.size === 0 && !f.name)) {
      setResult({ accepted: false, message: "Rejected — nothing was sent to creators", errors: [{ code: "V-01", level: "ERROR", sheet: "File", row: null, field: "file", value: null, message: "No file was chosen.", fix: "Choose your roster (.xlsx) first." }] });
      return;
    }
    setBusy(true);
    setResult(null);
    setTimes(null);
    try {
      const res = await fetch("/api/runs", { method: "POST", body: fd, headers: { Accept: "application/json" } });
      const data = (await res.json()) as Result;
      if (res.status >= 500) setResult({ accepted: false, message: `Something went wrong on our side (ref ${data.errorId}). Nothing was sent to creators.`, error: data.error });
      else if (res.status === 429) setResult({ accepted: false, message: "Rejected — nothing was sent to creators", error: (data as { error?: string }).error });
      else setResult(data);
      if (data.accepted && data.runId) {
        try {
          const run = (await (await fetch(`/api/runs/${data.runId}`)).json()) as { uploadedAt: string; deadlineAt: string; settings: { reminderAfterMin: number } };
          setTimes({ nudge: ist(new Date(new Date(run.uploadedAt).getTime() + run.settings.reminderAfterMin * 60000)), summary: ist(new Date(run.deadlineAt)) });
        } catch {
          // times are a nicety
        }
        if (autoOpen) setTimeout(() => router.push(`/runs/${data.runId}?uploaded=1`), 2200);
      }
    } catch (err) {
      setResult({ accepted: false, message: "We couldn't reach the server. Nothing was sent to creators — try again.", error: String(err) });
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
      void runPreview(f);
    }
  }

  const count = preview?.ok ? preview.invites ?? 0 : null;
  const buttonLabel = busy ? "Checking and sending…" : count !== null ? (count === 0 ? "Upload (nobody to email)" : `Send ${count} invite${count === 1 ? "" : "s"}`) : "Upload and send invites";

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
          className={`block cursor-pointer rounded-[20px] border-2 border-dashed px-4 py-8 text-center transition-colors ${drag ? "border-leaf bg-leaf-soft" : "border-line bg-cream hover:border-leaf/40"}`}
        >
          <span className="mx-auto grid h-11 w-11 place-items-center rounded-full bg-leaf-soft text-xl text-leaf">
            <IconUpload />
          </span>
          <span className="mt-3 block text-base font-semibold text-ink">Drop your roster here, or choose a file</span>
          <span className="mt-1 block text-xs text-ink-soft">The Excel template with a Creators sheet and an Invitations sheet · up to 5 MB</span>
          <input
            ref={inputRef}
            type="file"
            name="file"
            accept=".xlsx,.xls"
            data-testid="upload-input"
            className="mx-auto mt-4 block max-w-full text-sm text-ink-soft file:mr-3 file:rounded-xl file:border-0 file:bg-paper file:px-3 file:py-2 file:text-sm file:font-semibold file:text-ink file:shadow-sm"
            onChange={(e) => {
              const f = e.target.files?.[0];
              setFileName(f?.name ?? "");
              void runPreview(f);
            }}
          />
          {fileName && <span className="mt-2 block text-xs text-ink-soft">Chosen: {fileName}</span>}
        </label>

        {withPreview && (previewing || preview) && (
          <div className="mt-4 rounded-2xl border border-line bg-paper p-4" data-testid="upload-preview" aria-live="polite">
            {previewing && <div className="skeleton h-14" aria-label="Reading your roster" />}
            {preview?.ok && (
              <div>
                <div className="font-display text-lg font-semibold">{preview.name}</div>
                <div className="mt-1 grid gap-x-6 gap-y-1 text-sm text-ink-soft sm:grid-cols-2">
                  <span>
                    <b className="text-ink">{preview.creators}</b> creator{preview.creators === 1 ? "" : "s"}
                    {preview.optedOut ? ` (${preview.optedOut} opted out earlier — we won't email them)` : ""}
                  </span>
                  <span>Posting by {preview.deadlines?.join(", ")}</span>
                  <span className="tabular">If everyone says yes at standard: {inr(preview.totals?.atStandard ?? 0)}</span>
                  <span className="tabular">At most (everyone at max): {inr(preview.totals?.atMax ?? 0)}</span>
                </div>
                {preview.practiceOnly && <p className="mt-2 text-xs text-ink-soft">Every address is a test address (like example.com), so we&apos;ll show the emails here instead of sending them.</p>}
                {!!preview.warnings?.length && <p className="mt-2 text-xs text-ink-soft">We&apos;ll tidy {preview.warnings.length} small thing{preview.warnings.length === 1 ? "" : "s"} in your file — nothing for you to fix.</p>}
              </div>
            )}
            {preview && !preview.ok && (
              <div>
                <div className="font-semibold text-coral">This file needs a few fixes before anything is sent:</div>
                <ul className="mt-2 space-y-1 text-sm">
                  {(preview.problems ?? []).slice(0, 8).map((p, i) => (
                    <li key={i} className="flex gap-2">
                      <span aria-hidden="true">☐</span>
                      <span>
                        <b>{p.where}:</b> {plainFields(p.message)} <span className="text-ink-soft">{plainFields(p.fix)}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}

        <div className="mt-4 flex flex-wrap items-center gap-3">
          <button type="submit" className="btn btn-primary px-5 py-3 text-base" disabled={busy} data-testid="upload-submit">
            {buttonLabel}
          </button>
          <span className="text-xs text-ink-soft">If anything in the file is wrong, nothing is sent to creators.</span>
        </div>
        <button type="submit" name="mode" value="sandbox" className="mt-2 text-sm font-semibold text-leaf underline-offset-4 hover:underline disabled:opacity-50" disabled={busy} data-testid="upload-practice">
          {PRACTICE_UPLOAD}
        </button>
      </form>

      {result && (
        <div data-testid="upload-result" data-accepted={result.accepted ? "true" : "false"} aria-live="polite" className={`anim-rise mt-5 rounded-2xl border p-4 ${result.accepted ? "border-leaf/25 bg-leaf-soft" : "border-coral/25 bg-coral-bg"}`}>
          {result.accepted ? (
            <div>
              <div className="flex items-center gap-2 font-display text-xl font-semibold text-leaf">
                <IconCheck /> {invitesHeadline(result.invitesSent ?? 0)}
              </div>
              <p className="mt-1 text-sm text-ink">
                {times ? `We'll nudge silent creators at ${times.nudge} · you'll get the summary by ${times.summary}.` : "We'll nudge anyone who stays silent, and send you one summary."}
              </p>
              <p className="mt-1 text-xs text-ink-soft">
                Accepted — {result.invitesSent ?? 0} invitation{result.invitesSent === 1 ? "" : "s"} sent. {(() => {
                  if (result.mode === "sandbox") return PRACTICE_NOTE;
                  const to = (result.invitations ?? []).filter((i) => i.status === "INVITED").map((i) => i.creatorEmail);
                  if (to.length && to.every(isReservedDomain)) return to.length === 1 ? TEST_ADDRESS_NOTE : TEST_ADDRESSES_NOTE;
                  return "";
                })()}
              </p>
              {result.runId && (
                <a className="btn btn-primary mt-3" href={`/runs/${result.runId}`}>
                  Open campaign
                </a>
              )}
            </div>
          ) : (
            <div>
              <div className="font-display text-xl font-semibold text-coral">{result.message}</div>
              {result.error && <div className="mt-1 text-sm text-coral">{result.error}</div>}
              {result.errors && result.errors.length > 0 && (
                <div className="mt-2">
                  <p className="text-sm text-ink">
                    Fix {result.errors.length === 1 ? "this" : `these ${result.errors.length} things`} and upload again.{" "}
                    {result.managerNotified && result.managerNotified.length > 0 ? `We've emailed the same list to ${result.managerNotified.map((m) => m.email).join(", ")}.` : result.managerNotice ?? ""}
                  </p>
                  <div className="mt-3">
                    <IssueList issues={result.errors} />
                  </div>
                </div>
              )}
            </div>
          )}
          {result.warnings && result.warnings.length > 0 && (
            <div className="mt-3">
              <TidyUpList warnings={result.warnings} />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
