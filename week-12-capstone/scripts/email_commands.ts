// Connects the WhatsApp "approve / cancel / drafts" commands to the email workflow.

import { DraftStore } from "./email_store";
import { approveDraft, cancelDraft, pendingDrafts } from "./email_workflow";
import type { WorkflowDeps } from "./email_workflow";
import type { WhatsAppDeps } from "./whatsapp_handler";

export function makeEmailCommands(deps: WorkflowDeps = { store: new DraftStore() }): NonNullable<WhatsAppDeps["email"]> {
  return {
    approve: async (id, userId) => (await approveDraft(id, userId, deps)).message,
    cancel: (id, userId) => cancelDraft(id, userId, deps).message,
    listPending: (userId) => {
      const drafts = pendingDrafts(userId, deps);
      if (drafts.length === 0) return "You have no email drafts waiting for approval.";
      return [
        `✉️ ${drafts.length} draft${drafts.length === 1 ? "" : "s"} waiting for approval:`,
        ...drafts.map((d) => `• ${d.id} — "${d.subject}" to ${d.to}`),
        "",
        'Reply "approve <ID>" to send or "cancel <ID>" to discard.',
      ].join("\n");
    },
  };
}
