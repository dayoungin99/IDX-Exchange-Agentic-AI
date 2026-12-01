// Sends an email that a human has already approved.
// Sending is OFF unless EMAIL_SEND_ENABLED=1, so a test or a misrouted message
// can never email anyone by accident.

import type { Draft } from "./email_store";

export interface MailMessage {
  from: string;
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface MailTransport {
  sendMail(message: MailMessage): Promise<{ messageId?: string }>;
}

export function sendingEnabled(): boolean {
  return process.env.EMAIL_SEND_ENABLED === "1";
}

// Gmail via nodemailer, using EMAIL_USER and EMAIL_PASSWORD (a Gmail app password) from .env.
export async function createGmailTransport(): Promise<MailTransport> {
  const user = process.env.EMAIL_USER;
  const pass = process.env.EMAIL_PASSWORD;
  if (!user || !pass) throw new Error("EMAIL_USER and EMAIL_PASSWORD must be set to send email.");

  const nodemailer = (await import("nodemailer")).default;
  return nodemailer.createTransport({ service: "gmail", auth: { user, pass } }) as unknown as MailTransport;
}

// Only drafts the workflow has moved to "sending" (i.e. approved) can be sent.
export async function sendApprovedEmail(draft: Draft, transport: MailTransport): Promise<string | undefined> {
  if (draft.status !== "sending") {
    throw new Error(`Refusing to send draft ${draft.id}: status is ${draft.status}, not approved.`);
  }

  const info = await transport.sendMail({
    from: process.env.EMAIL_USER ?? "",
    to: draft.to,
    subject: draft.subject,
    text: draft.text,
    html: draft.html,
  });

  return info.messageId;
}
