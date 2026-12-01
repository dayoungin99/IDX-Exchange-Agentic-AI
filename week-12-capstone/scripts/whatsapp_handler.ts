// WhatsApp message handler: WhatsApp → orchestrate() → agents → formatted WhatsApp reply.

import type { OrchestratorResult } from "./orchestrator";
import { formatForWhatsApp } from "./format_whatsapp";
import type { WhatsAppStyle } from "./format_whatsapp";

export interface WhatsAppDeps {
  orchestrate: (message: string, userId: string) => Promise<OrchestratorResult>;
  clearSession: (userId: string) => void;
  // OpenClaw's WhatsApp channel already shows "typing…" during an agent turn,
  // so the default is a no-op; a direct WhatsApp integration would send presence here.
  sendTypingIndicator?: (userId: string) => Promise<void>;
  style?: WhatsAppStyle;
  // Week 11 email approval gate. Only an explicit "approve <ID>" from the
  // draft's owner reaches approveDraft.
  email?: {
    approve: (draftId: string, userId: string) => Promise<string>;
    cancel: (draftId: string, userId: string) => string;
    listPending: (userId: string) => string;
  };
}

const MAX_INPUT_CHARS = 1000;
const MEDIA_PLACEHOLDER = /^\s*<media:(image|video|audio|document|sticker)>\s*$/i;
const RESET_COMMAND = /^\s*(reset|start over|new search|clear)\s*[.!]?\s*$/i;
const HELP_COMMAND = /^\s*(help|menu|\?|hi|hello|hey)\s*[.!]?\s*$/i;

// The whole message must be exactly "approve ABC234" / "cancel ABC234".
const APPROVE_COMMAND = /^\s*approve\s+([A-Za-z0-9]{6})\s*[.!]?\s*$/i;
const CANCEL_COMMAND = /^\s*(?:cancel|discard|delete)\s+([A-Za-z0-9]{6})\s*[.!]?\s*$/i;
const PENDING_COMMAND = /^\s*(drafts|pending( emails?| drafts?)?|my drafts)\s*[.!?]?\s*$/i;
// Vague confirmations are NOT approval: the user must name the draft.
const VAGUE_APPROVAL = /^\s*(yes|yep|yeah|ok(ay)?|sure|send( it)?|approve|go ahead|confirm(ed)?|do it)\s*[.!]?\s*$/i;

export const ERROR_REPLY = "Sorry, I hit an issue. Please try again.";

export function helpMessage(style: WhatsAppStyle = "markdown"): string {
  const b = (t: string) => (style === "markdown" ? `**${t}**` : `*${t}*`);
  return [
    `👋 ${b("IDX Real Estate Assistant")}`,
    "Here's what I can do:",
    "",
    `🔎 ${b("Search")} — "Find 3 bed condos in Irvine under $1.2M"`,
    `🧭 ${b("Describe it")} — "Modern downtown condo with city views near the water"`,
    `📊 ${b("Market")} — "Is now a good time to buy in San Diego?"`,
    `✨ ${b("Similar homes")} — "Show me listings similar to 1118422731"`,
    `📚 ${b("Terms")} — "What does DOM mean?"`,
    `✉️ ${b("Email draft")} — "Email a weekly market report for Irvine to client@example.com"`,
    `✅ ${b("Approve")} — "approve <ID>" sends a draft; "cancel <ID>" discards it; "drafts" lists them`,
    "",
    'Type "reset" to start a new search.',
  ].join("\n");
}

// One session per WhatsApp sender: "+1 (555) 123-4567" -> "whatsapp:15551234567".
export function whatsAppUserId(sender: string): string {
  const digits = sender.replace(/@.*$/, "").replace(/\D/g, "");
  if (!digits) throw new Error("Missing WhatsApp sender number");
  return `whatsapp:${digits}`;
}

export async function onWhatsAppMessage(
  message: string,
  sender: string,
  deps: WhatsAppDeps
): Promise<string> {
  const style = deps.style ?? "markdown";
  const userId = whatsAppUserId(sender);
  const text = message.trim().slice(0, MAX_INPUT_CHARS);

  if (!text) return helpMessage(style);
  if (MEDIA_PLACEHOLDER.test(text)) {
    return "I can only read text messages for now. Please type your question.";
  }
  if (HELP_COMMAND.test(text)) return helpMessage(style);
  if (RESET_COMMAND.test(text)) {
    deps.clearSession(userId);
    return "🔄 Okay, starting fresh. Which city are you interested in?";
  }

  if (deps.email) {
    const approve = text.match(APPROVE_COMMAND);
    if (approve) return deps.email.approve(approve[1].toUpperCase(), userId);

    const cancel = text.match(CANCEL_COMMAND);
    if (cancel) return deps.email.cancel(cancel[1].toUpperCase(), userId);

    if (PENDING_COMMAND.test(text)) return deps.email.listPending(userId);

    if (VAGUE_APPROVAL.test(text)) {
      return (
        "To send an email I need the draft ID, so nothing is sent by mistake. " +
        'Reply "approve <ID>" (for example "approve K7M2QX"), or "drafts" to see your pending drafts.'
      );
    }
  }

  await deps.sendTypingIndicator?.(userId);

  try {
    const result = await deps.orchestrate(text, userId);
    return formatForWhatsApp(result, style);
  } catch (err) {
    // Log the details for the developer; never show stack traces or credentials to the user.
    console.error("Orchestration error:", err instanceof Error ? err.message : err);
    return ERROR_REPLY;
  }
}
