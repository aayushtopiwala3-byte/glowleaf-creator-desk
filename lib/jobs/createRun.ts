// Upload → validate → (REJECTED run + rejection notices to managers) or (ACTIVE run + invites).

import { and, eq, gte, inArray, isNull } from "drizzle-orm";
import { getEnv } from "../env";
import type { DB } from "../db/client";
import { creators, decisions, invitations, messages, runCreators, runs, suppression } from "../db/schema";
import { parseRoster } from "../roster/parse";
import type { Issue } from "../roster/types";
import { getSettings, snapshotFor } from "../settings";
import { DEMO_TIMERS, type RunSettings } from "../settings-defaults";
import { inviteEmail, rejectionEmail } from "../email/templates";
import { newId, replyToken, sha256, shortId } from "../ids";
import { createOutbound, dispatch } from "./outbox";
import { activeBrand } from "./context";
import { escalationEmail } from "../email/templates";
import { escalations } from "../db/schema";
import { invLink, invCtx } from "./apply";
import { formatInr } from "../format";
import { isReservedDomain } from "../email/reserved";
import { campaignName } from "../ui/copy";

export interface CreateRunInput {
  buffer: Uint8Array;
  fileName: string;
  mode: "live" | "sandbox";
  demo?: boolean;
  now?: Date;
  /** V4 §1: "test" for automated suites (never shown in founder views). */
  source?: "user" | "test";
}

export interface CreateRunResult {
  httpStatus: 201 | 422;
  runId: string;
  body: Record<string, unknown>;
}

export async function createRun(db: DB, input: CreateRunInput): Promise<CreateRunResult> {
  const now = input.now ?? new Date();
  const appSettings = await getSettings(db);
  const effectiveMode: "live" | "sandbox" = input.mode === "sandbox" || !appSettings.live_sending ? "sandbox" : "live";
  // D24: live-sending off keeps live timers; explicit sandbox uses sandbox timers; demo uses demo timers.
  let snapshot: RunSettings = snapshotFor(appSettings, input.mode === "sandbox" ? "sandbox" : "live");
  if (input.demo) snapshot = { ...snapshot, ...DEMO_TIMERS };
  const brand = await activeBrand(db);
  const result = parseRoster(input.buffer, { fileName: input.fileName, now });
  const runId = newId();
  const sid = shortId();
  const fileSha = sha256(input.buffer);
  const links = { run: `/runs/${runId}`, status: `/api/runs/${runId}`, summary: `/api/runs/${runId}/summary` };

  if (!result.ok) {
    const managerEmails = result.managerEmails;
    const ids: string[] = [];
    await db.transaction(async (tx) => {
      await tx.insert(runs).values({
        id: runId,
        shortId: sid,
        brandId: brand.id,
        mode: effectiveMode,
        isDemo: !!input.demo,
        source: input.source ?? "user",
        fileName: input.fileName,
        fileSha256: fileSha,
        status: "REJECTED",
        uploadedAt: now,
        deadlineAt: null,
        settingsSnapshot: snapshot,
        errors: result.errors,
        warnings: result.warnings,
        managerNotified: managerEmails,
      });
      const rendered = rejectionEmail(input.fileName, now, result.errors);
      for (const m of managerEmails) {
        const res = await createOutbound(tx, { run: { id: runId, status: "REJECTED", mode: effectiveMode }, liveSending: snapshot.liveSending, senderName: brand.senderName, kind: "rejection", to: m, rendered, managerEmails });
        ids.push(res.messageId);
      }
    });
    await dispatch(db, { ids, budgetMs: 20000 });
    return {
      httpStatus: 422,
      runId,
      body: {
        accepted: false,
        status: "REJECTED",
        runId,
        creatorsContacted: 0,
        managerNotified: managerEmails.map((m) => ({ email: m, delivery: isReservedDomain(m) ? "simulated (reserved test domain)" : effectiveMode === "sandbox" ? "simulated (sandbox)" : "sent" })),
        managerNotice: managerEmails.length ? null : "No valid manager_email was found in the file, so the rejection is shown here only (no email could be sent).",
        errorCount: result.errors.length,
        errors: result.errors,
        warnings: result.warnings,
        links,
      },
    };
  }

  // Accepted.
  const creatorEmails = [...new Set(result.creators.map((c) => c.email))];
  const suppressedRows = creatorEmails.length
    ? await db.select({ email: suppression.email }).from(suppression).where(and(inArray(suppression.email, creatorEmails), isNull(suppression.liftedAt)))
    : [];
  const suppressed = new Set(suppressedRows.map((r) => r.email));

  // D37 Gmail budget guard: never send half a campaign. Count real (non-reserved) sends in the rolling
  // 24 h; if this file's invites would pass EMAIL_DAILY_LIMIT, reject the whole upload (V-31).
  if (effectiveMode === "live") {
    const limit = getEnv().EMAIL_DAILY_LIMIT;
    const since = new Date(now.getTime() - 86400000);
    const recent = await db
      .select({ to: messages.toAddr })
      .from(messages)
      .where(and(eq(messages.direction, "out"), inArray(messages.status, ["sent", "sending", "queued"]), gte(messages.createdAt, since)));
    const used = recent.filter((m) => !isReservedDomain(m.to)).length;
    const byId = new Map(result.creators.map((c) => [c.creatorId.toLowerCase(), c]));
    const needed = result.invitations.filter((i) => {
      const c = byId.get(i.creatorId.toLowerCase());
      return c && !isReservedDomain(c.email) && !suppressed.has(c.email);
    }).length;
    if (needed > 0 && used + needed > limit) {
      const err: Issue = {
        code: "V-31",
        level: "ERROR",
        sheet: "File",
        row: null,
        field: null,
        value: null,
        message: `Daily email limit would be exceeded: ${used} of ${limit} used in the last 24 hours; this file needs ${needed}.`,
        fix: "Upload again once older sends fall out of the 24-hour window, split the roster, or raise EMAIL_DAILY_LIMIT if your email provider allows more.",
      };
      await db.insert(runs).values({ id: runId, shortId: sid, brandId: brand.id, mode: effectiveMode, isDemo: !!input.demo,
        source: input.source ?? "user", fileName: input.fileName, fileSha256: fileSha, status: "REJECTED", uploadedAt: now, deadlineAt: null, settingsSnapshot: snapshot, errors: [err], warnings: result.warnings, managerNotified: [] });
      return {
        httpStatus: 422,
        runId,
        body: { accepted: false, status: "REJECTED", runId, creatorsContacted: 0, managerNotified: [], managerNotice: "No rejection email was sent, because the daily email limit is the problem.", errorCount: 1, errors: [err], warnings: result.warnings, links },
      };
    }
  }
  const info: Issue[] = [];
  const createdIds: string[] = [];
  const deadlineAt = new Date(now.getTime() + snapshot.runDeadlineMin * 60000);
  const managerEmails = [...new Set(result.invitations.map((i) => i.managerEmail))];
  const invSummaries: { inviteId: string; creatorEmail: string; status: string }[] = [];

  await db.transaction(async (tx) => {
    await tx.insert(runs).values({
      id: runId,
      shortId: sid,
      brandId: brand.id,
      mode: effectiveMode,
      isDemo: !!input.demo,
        source: input.source ?? "user",
      fileName: input.fileName,
      fileSha256: fileSha,
      status: "ACTIVE",
      uploadedAt: now,
      deadlineAt,
      settingsSnapshot: snapshot,
      errors: [],
      warnings: result.warnings,
      managerNotified: [],
      displayName: campaignName(result.invitations.map((i) => i.campaign)),
    });
    const rcIds = new Map<string, string>();
    for (const c of result.creators) {
      const id = newId();
      rcIds.set(c.creatorId.toLowerCase(), id);
      await tx.insert(runCreators).values({ id, runId, creatorId: c.creatorId, name: c.name, email: c.email, niche: c.niche, standardFee: c.standardFee, maxFee: c.maxFee, sheetRow: c.row });
      await tx
        .insert(creators)
        .values({ email: c.email, name: c.name, niche: c.niche, firstSeen: now, lastSeen: now })
        .onConflictDoUpdate({ target: creators.email, set: { name: c.name, niche: c.niche, lastSeen: now } });
    }
    const byId = new Map(result.creators.map((c) => [c.creatorId.toLowerCase(), c]));
    for (const inv of result.invitations) {
      const c = byId.get(inv.creatorId.toLowerCase())!;
      const id = newId();
      const isSupp = suppressed.has(c.email);
      const base = {
        id,
        runId,
        inviteId: inv.inviteId,
        sheetOrder: inv.sheetOrder,
        sheetRow: inv.row,
        runCreatorId: rcIds.get(c.creatorId.toLowerCase())!,
        creatorId: c.creatorId,
        creatorName: c.name,
        creatorEmail: c.email,
        standardFee: c.standardFee,
        maxFee: c.maxFee,
        campaign: inv.campaign,
        deliverables: inv.deliverables,
        postDeadline: inv.postDeadline,
        managerEmail: inv.managerEmail,
        currentOffer: c.standardFee,
        replyToken: replyToken(inv.inviteId, sid),
        lastActivityAt: now,
        createdAt: now,
        updatedAt: now,
      };
      if (isSupp) {
        await tx.insert(invitations).values({ ...base, state: "DECLINED", finalStatus: "DECLINED", finalReason: "previously asked not to be emailed", awaitingSince: null });
        await tx.insert(decisions).values({ id: newId(), runId, invitationId: id, ruleId: "V-28", fromState: "NEW", toState: "DECLINED", inputs: { email: c.email }, explanation: "This creator previously asked not to be emailed (suppression list), so the invitation was created as DECLINED and no email was sent (D7).", actor: "system", createdAt: now });
        info.push({ code: "V-28", level: "INFO", sheet: "Invitations", row: inv.row, field: "creator_id", value: c.creatorId, message: `Invitation ${inv.inviteId}: ${c.email} previously asked not to be emailed. Created as DECLINED; no email sent.`, fix: "The manager can lift a suppression on /settings with a reason." });
        invSummaries.push({ inviteId: inv.inviteId, creatorEmail: c.email, status: "DECLINED" });
        continue;
      }
      await tx.insert(invitations).values({ ...base, state: "INVITED", awaitingSince: now, lastAsked: "invite" });
      const rendered = inviteEmail(brand, { inviteId: inv.inviteId, creatorName: c.name, creatorEmail: c.email, campaign: inv.campaign, deliverables: inv.deliverables, postDeadline: inv.postDeadline, standardFee: c.standardFee, maxFee: c.maxFee });
      const res = await createOutbound(tx, {
        run: { id: runId, status: "ACTIVE", mode: effectiveMode },
        liveSending: snapshot.liveSending,
        senderName: brand.senderName,
        kind: "invite",
        to: c.email,
        rendered,
        managerEmails,
        suppressed: false,
        invitation: { row: { ...base, lastOurMessageId: null, threadReferences: null }, stateBefore: "INVITED_PENDING", agreedFee: null, currentOffer: c.standardFee, counterAllowed: snapshot.counterEnabled, outboundCount: 0 },
      });
      createdIds.push(res.messageId);
      if (res.blocked) {
        // Guard blocked the invite (e.g. roster text contains an amount above max): escalate, never send.
        await tx
          .update(invitations)
          .set({ state: "ESCALATED", finalStatus: "ESCALATED", finalReason: "system guard blocked an email", escalationReason: "system guard blocked an email", awaitingSince: null })
          .where(inArray(invitations.id, [id]));
        await tx.insert(escalations).values({ id: newId(), runId, invitationId: id, category: "other", quote: "(no creator words — blocked by the outbound guard)", feeContext: res.guard.blockedReason ?? "", status: "open", createdAt: now });
        const row = { ...base, state: "ESCALATED" } as unknown as Parameters<typeof invCtx>[0];
        const er = escalationEmail(invCtx(row), { category: "other", quote: "", feeContext: `offered ${formatInr(c.standardFee)}, approved max ${formatInr(c.maxFee)}`, aiSummary: null, reader: "none", holdingNoteSent: false, link: invLink(runId, inv.inviteId), guardReason: res.guard.blockedReason ?? "guard blocked the invite" });
        const m = await createOutbound(tx, { run: { id: runId, status: "ACTIVE", mode: effectiveMode }, liveSending: snapshot.liveSending, senderName: brand.senderName, kind: "escalation", to: inv.managerEmail, rendered: er, managerEmails, invitation: { row: { ...base, lastOurMessageId: null, threadReferences: null }, stateBefore: "INVITED", agreedFee: null, currentOffer: c.standardFee, counterAllowed: true, outboundCount: 0 } });
        createdIds.push(m.messageId);
        await tx.insert(decisions).values({ id: newId(), runId, invitationId: id, ruleId: "R-01+GUARD", fromState: "NEW", toState: "ESCALATED", inputs: { guard: res.guard.blockedReason }, explanation: `The outbound guard blocked the invite email (${res.guard.blockedReason}). Nothing was sent to the creator; escalated to the manager.`, actor: "system", createdAt: now });
        invSummaries.push({ inviteId: inv.inviteId, creatorEmail: c.email, status: "ESCALATED" });
      } else {
        await tx.update(invitations).set({ outboundCount: 1, lastOurMessageId: res.ourMessageId }).where(inArray(invitations.id, [id]));
        await tx.insert(decisions).values({ id: newId(), runId, invitationId: id, ruleId: "R-01", fromState: "NEW", toState: "INVITED", inputs: { offer: c.standardFee }, explanation: `Invite sent offering the standard fee on file, ${formatInr(c.standardFee)}.`, actor: "system", createdAt: now });
        invSummaries.push({ inviteId: inv.inviteId, creatorEmail: c.email, status: "INVITED" });
      }
    }
    if (info.length) await tx.update(runs).set({ warnings: [...result.warnings, ...info] }).where(inArray(runs.id, [runId]));
  });

  await dispatch(db, { ids: createdIds, budgetMs: 40000 });
  // Settle anything already terminal (e.g. every creator suppressed → summary right away).
  const { tickRun } = await import("./tick");
  await tickRun(db, runId);

  const invitesSent = invSummaries.filter((i) => i.status === "INVITED").length;
  return {
    httpStatus: 201,
    runId,
    body: {
      runId,
      status: "ACTIVE",
      accepted: true,
      mode: effectiveMode,
      invitesSent,
      invitations: invSummaries,
      warnings: [...result.warnings, ...info],
      deadlineAt: deadlineAt.toISOString(),
      links,
    },
  };
}
