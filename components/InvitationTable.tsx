"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, StatusPill } from "./ui";
import type { FounderStatus } from "@/lib/ui/copy";
import { Countdown } from "./live";

export interface InvView {
  inviteId: string;
  creatorName: string;
  creatorEmail: string;
  managerEmail: string;
  state: string;
  finalStatus: string | null;
  finalReason: string | null;
  agreedFee: number | null;
  standardFee: number;
  maxFee: number;
  currentOffer: number;
  lateReply: boolean;
  bounced: boolean;
  lastActivityAt: string;
  sheetOrder: number;
  next: { what: string; at: string } | null;
  lastEmailStatus: string | null;
  founder?: FounderStatus;
  href?: string;
}

const inr = (n: number | null) => (n === null ? "—" : `₹${new Intl.NumberFormat("en-IN").format(n)}`);
const NEXT_LABEL: Record<string, string> = { reminder: "nudge in", no_response: "wrap-up in", window_close: "window closes in" };

export function InvitationTable({ runId, rows, offsetMs }: { runId: string; rows: InvView[]; offsetMs: number }) {
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("ALL");
  const [manager, setManager] = useState("ALL");
  const [sort, setSort] = useState<"invite" | "creator" | "fee" | "activity">("invite");
  const managers = useMemo(() => [...new Set(rows.map((r) => r.managerEmail))], [rows]);
  const shown = useMemo(() => {
    const ql = q.trim().toLowerCase();
    const list = rows.filter((r) => {
      const st = r.finalStatus ?? "IN_PROGRESS";
      if (status !== "ALL" && st !== status) return false;
      if (manager !== "ALL" && r.managerEmail !== manager) return false;
      if (ql && !`${r.inviteId} ${r.creatorName} ${r.creatorEmail}`.toLowerCase().includes(ql)) return false;
      return true;
    });
    const by = {
      invite: (a: InvView, b: InvView) => a.sheetOrder - b.sheetOrder,
      creator: (a: InvView, b: InvView) => a.creatorName.localeCompare(b.creatorName),
      fee: (a: InvView, b: InvView) => (b.agreedFee ?? -1) - (a.agreedFee ?? -1),
      activity: (a: InvView, b: InvView) => b.lastActivityAt.localeCompare(a.lastActivityAt),
    }[sort];
    return [...list].sort(by);
  }, [rows, q, status, manager, sort]);

  return (
    <div>
      <div className="mb-3 grid gap-2 sm:grid-cols-4">
        <input className="input" placeholder="Search invite, creator, email" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="ALL">Everyone</option>
          <option value="IN_PROGRESS">Waiting or talking</option>
          <option value="CONFIRMED">Locked</option>
          <option value="DECLINED">Passed</option>
          <option value="NO_RESPONSE">No reply</option>
          <option value="ESCALATED">Needs you / handled</option>
        </select>
        <select className="input" value={manager} onChange={(e) => setManager(e.target.value)}>
          <option value="ALL">All managers</option>
          {managers.map((m) => (
            <option key={m} value={m}>
              {m}
            </option>
          ))}
        </select>
        <select className="input" value={sort} onChange={(e) => setSort(e.target.value as typeof sort)}>
          <option value="invite">Sort: roster order</option>
          <option value="creator">Sort: name</option>
          <option value="fee">Sort: locked fee</option>
          <option value="activity">Sort: latest activity</option>
        </select>
      </div>
      <div className="overflow-x-auto">
        <table className="data" data-testid="invitation-table">
          <thead>
            <tr>
              <th>Creator</th>
              <th>Status</th>
              <th>Fee</th>
              <th>Offer / max</th>
              <th>Next</th>
              <th>Owner</th>
            </tr>
          </thead>
          <tbody>
            {shown.map((r) => (
              <tr key={r.inviteId} data-invite={r.inviteId} data-status={r.finalStatus ?? r.state}>
                <td>
                  <Link className="font-semibold text-ink hover:text-leaf" href={r.href ?? `/runs/${runId}/inv/${encodeURIComponent(r.inviteId)}`} scroll={false}>
                    {r.creatorName}
                  </Link>
                  <div className="text-xs text-ink-soft">
                    {r.inviteId} · {r.creatorEmail}
                  </div>
                </td>
                <td>
                  <div className="flex flex-wrap gap-1">
                    {r.founder ? <StatusPill status={r.founder.key} label={r.founder.label} /> : <Badge>{r.finalStatus ?? r.state}</Badge>}
                    {r.bounced && <Badge tone="bounced">bounced</Badge>}
                    {r.lateReply && <Badge tone="late">late reply</Badge>}
                    {r.lastEmailStatus === "failed" && <Badge tone="failed">send failed</Badge>}
                    {r.lastEmailStatus === "blocked" && <Badge tone="blocked">held by a safety check</Badge>}
                  </div>
                  {(r.founder?.sub || r.finalReason) && <div className="mt-0.5 text-xs text-ink-soft">{r.founder?.sub ?? r.finalReason}</div>}
                </td>
                <td className="whitespace-nowrap font-medium">{r.finalStatus === "CONFIRMED" ? inr(r.agreedFee) : "—"}</td>
                <td className="whitespace-nowrap text-xs text-stone-600">
                  {inr(r.currentOffer)} / {inr(r.maxFee)}
                </td>
                <td className="whitespace-nowrap text-xs">{r.next ? <Countdown at={r.next.at} offsetMs={offsetMs} prefix={`${NEXT_LABEL[r.next.what] ?? r.next.what} `} /> : "—"}</td>
                <td className="text-xs text-stone-500">{r.managerEmail}</td>
              </tr>
            ))}
            {shown.length === 0 && (
              <tr>
                <td colSpan={6} className="py-6 text-center text-ink-soft">
                  No invitations match these filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
