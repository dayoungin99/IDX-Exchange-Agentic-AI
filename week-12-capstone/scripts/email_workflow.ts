// Draft-then-approve workflow.
//   STEP 1  createEmailDraft()  -> status "pending_approval" (never sends)
//   STEP 2  approveDraft()      -> only on an explicit "approve <ID>" from the same user;
//                                  re-checks every guardrail, then sends (or dry-runs).
//   cancelDraft()               -> discards a pending draft.

import { DraftStore } from "./email_store";
import type { Draft, DraftKind } from "./email_store";
import {
  checkDraftSafety,
  validateRecipient,
  redact,
  DRAFT_TTL_HOURS,
  MAX_SENDS_PER_HOUR,
} from "./email_guardrails";
import { sendApprovedEmail, sendingEnabled, createGmailTransport } from "./email_sender";
import type { MailTransport } from "./email_sender";

export interface WorkflowDeps {
  store: DraftStore;
  getTransport?: () => Promise<MailTransport>;
  isSendingEnabled?: () => boolean;
  now?: () => Date;
  log?: (line: string) => void;
}

export interface WorkflowResult {
  ok: boolean;
  message: string;
  draft?: Draft;
}

function defaults(deps: WorkflowDeps) {
  return {
    store: deps.store,
    getTransport: deps.getTransport ?? createGmailTransport,
    isSendingEnabled: deps.isSendingEnabled ?? sendingEnabled,
    now: deps.now ?? (() => new Date()),
    // Every log line goes through redact() so credentials never reach the logs.
    log: (line: string) => (deps.log ?? console.error)(redact(line)),
  };
}

export function createEmailDraft(
  input: { userId: string; kind: DraftKind; to: string; subject: string; text: string; html: string },
  deps: WorkflowDeps
): WorkflowResult {
  const { store, now } = defaults(deps);

  const recipientProblem = validateRecipient(input.to);
  if (recipientProblem) return { ok: false, message: recipientProblem };

  const problems = checkDraftSafety(input);
  if (problems.length > 0) {
    return { ok: false, message: `I can't draft this email: ${problems.join(" ")}` };
  }

  const draft = store.create(input, now());
  return { ok: true, message: `Draft ${draft.id} created and waiting for approval.`, draft };
}

function isExpired(draft: Draft, now: Date): boolean {
  return now.getTime() - new Date(draft.createdAt).getTime() > DRAFT_TTL_HOURS * 3600_000;
}

const STATUS_MESSAGES: Partial<Record<Draft["status"], string>> = {
  sending: "is already being sent",
  sent: "was already sent",
  approved_dry_run: "was already approved",
  cancelled: "was cancelled",
  expired: "has expired",
  blocked: "was blocked by a safety check",
  failed: "failed to send earlier; create a new draft",
};

export async function approveDraft(id: string, userId: string, deps: WorkflowDeps): Promise<WorkflowResult> {
  const { store, getTransport, isSendingEnabled, now, log } = defaults(deps);
  const draft = store.get(id);

  // Same reply for "missing" and "someone else's draft", so IDs can't be probed.
  if (!draft || draft.userId !== userId) {
    return { ok: false, message: `I couldn't find a pending draft ${id.toUpperCase()} for you.` };
  }

  if (draft.status !== "pending_approval") {
    return { ok: false, message: `Draft ${draft.id} ${STATUS_MESSAGES[draft.status] ?? `is ${draft.status}`}.`, draft };
  }

  const at = now();

  if (isExpired(draft, at)) {
    const expired = store.update(draft.id, { status: "expired", decidedAt: at.toISOString() });
    return { ok: false, message: `Draft ${draft.id} expired (older than ${DRAFT_TTL_HOURS} hours). Ask me for a new one.`, draft: expired };
  }

  // Re-check everything at send time, not just when the draft was created.
  const problems = checkDraftSafety(draft);
  if (problems.length > 0) {
    const blocked = store.update(draft.id, { status: "blocked", decidedAt: at.toISOString(), note: problems.join(" ") });
    log(`Blocked draft ${draft.id}: ${problems.join(" ")}`);
    return { ok: false, message: `Draft ${draft.id} was not sent: ${problems.join(" ")}`, draft: blocked };
  }

  if (!isSendingEnabled()) {
    const dryRun = store.update(draft.id, {
      status: "approved_dry_run",
      decidedAt: at.toISOString(),
      note: "EMAIL_SEND_ENABLED is not 1",
    });
    log(`Dry run: draft ${draft.id} approved, not sent (sending disabled).`);
    return {
      ok: true,
      message: `Approved draft ${draft.id}, but email sending is turned off (EMAIL_SEND_ENABLED is not 1), so nothing was sent.`,
      draft: dryRun,
    };
  }

  const hourAgo = new Date(at.getTime() - 3600_000);
  if (store.countSentSince(hourAgo) >= MAX_SENDS_PER_HOUR) {
    return {
      ok: false,
      message: `Sending limit reached (${MAX_SENDS_PER_HOUR} emails per hour). Draft ${draft.id} is still pending; try again later.`,
      draft,
    };
  }

  // Mark as "sending" before the network call, so a second "approve" can't send it twice.
  const approved = store.update(draft.id, { status: "sending", decidedAt: at.toISOString() });

  try {
    const messageId = await sendApprovedEmail(approved, await getTransport());
    const sent = store.update(draft.id, { status: "sent", sentAt: now().toISOString(), messageId });
    log(`Sent draft ${draft.id} to ${draft.to}.`);
    return { ok: true, message: `✅ Sent "${draft.subject}" to ${draft.to}.`, draft: sent };
  } catch (error) {
    const reason = redact(error instanceof Error ? error.message : String(error));
    const failed = store.update(draft.id, { status: "failed", note: reason });
    log(`Send failed for draft ${draft.id}: ${reason}`);
    return { ok: false, message: `Sending draft ${draft.id} failed. Please check the email settings and try again.`, draft: failed };
  }
}

export function cancelDraft(id: string, userId: string, deps: WorkflowDeps): WorkflowResult {
  const { store, now } = defaults(deps);
  const draft = store.get(id);

  if (!draft || draft.userId !== userId) {
    return { ok: false, message: `I couldn't find a pending draft ${id.toUpperCase()} for you.` };
  }
  if (draft.status !== "pending_approval") {
    return { ok: false, message: `Draft ${draft.id} ${STATUS_MESSAGES[draft.status] ?? `is ${draft.status}`}.`, draft };
  }

  const cancelled = store.update(draft.id, { status: "cancelled", decidedAt: now().toISOString() });
  return { ok: true, message: `🗑️ Draft ${draft.id} cancelled. Nothing was sent.`, draft: cancelled };
}

export function pendingDrafts(userId: string, deps: WorkflowDeps): Draft[] {
  const { store, now } = defaults(deps);
  return store.list((d) => d.userId === userId && d.status === "pending_approval" && !isExpired(d, now()));
}
