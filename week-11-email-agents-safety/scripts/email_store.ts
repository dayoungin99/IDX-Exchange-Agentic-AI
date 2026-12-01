// Stores email drafts in a JSON file so a draft created in one message
// can be approved or cancelled in a later message.

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DEFAULT_DRAFTS_FILE = path.join(__dirname, "../drafts.json");

export type DraftKind = "market_report" | "listing_alert" | "property_summary" | "recommendation_digest";

export type DraftStatus =
  | "pending_approval"  // waiting for the user
  | "sending"           // approved, send in progress (blocks double approval)
  | "sent"
  | "approved_dry_run"  // approved while sending is turned off: nothing was sent
  | "cancelled"
  | "expired"
  | "blocked"           // failed a safety check at approval time
  | "failed";           // the mail server rejected it

export interface Draft {
  id: string;
  userId: string;
  kind: DraftKind;
  to: string;
  subject: string;
  text: string;
  html: string;
  status: DraftStatus;
  createdAt: string;
  decidedAt?: string;
  sentAt?: string;
  messageId?: string;
  note?: string;
}

// Readable IDs without look-alike characters (no 0/O, 1/I/L).
const ID_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

function newId(): string {
  const bytes = crypto.randomBytes(6);
  return Array.from(bytes, (b) => ID_ALPHABET[b % ID_ALPHABET.length]).join("");
}

export class DraftStore {
  constructor(private readonly file: string = DEFAULT_DRAFTS_FILE) {}

  private load(): Record<string, Draft> {
    if (!fs.existsSync(this.file)) return {};
    return JSON.parse(fs.readFileSync(this.file, "utf-8"));
  }

  private save(drafts: Record<string, Draft>): void {
    fs.writeFileSync(this.file, JSON.stringify(drafts, null, 2));
  }

  create(input: Omit<Draft, "id" | "status" | "createdAt">, now = new Date()): Draft {
    const drafts = this.load();
    let id = newId();
    while (drafts[id]) id = newId();

    const draft: Draft = { ...input, id, status: "pending_approval", createdAt: now.toISOString() };
    drafts[id] = draft;
    this.save(drafts);
    return draft;
  }

  get(id: string): Draft | undefined {
    return this.load()[id.toUpperCase()];
  }

  update(id: string, changes: Partial<Draft>): Draft {
    const drafts = this.load();
    const key = id.toUpperCase();
    if (!drafts[key]) throw new Error(`No draft ${id}`);
    drafts[key] = { ...drafts[key], ...changes };
    this.save(drafts);
    return drafts[key];
  }

  list(filter: (d: Draft) => boolean = () => true): Draft[] {
    return Object.values(this.load()).filter(filter).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  }

  countSentSince(since: Date): number {
    return this.list((d) => d.status === "sent" && !!d.sentAt && new Date(d.sentAt) >= since).length;
  }
}
