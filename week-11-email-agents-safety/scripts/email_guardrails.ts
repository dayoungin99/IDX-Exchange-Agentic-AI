// Safety guardrails for outbound email. Every rule here is checked again right before
// a send, so nothing can be emailed that skipped validation at draft time.

export const MAX_QUERY_ROWS = 50;         // never return more than 50 rows per query
export const DRAFT_TTL_HOURS = 24;        // drafts expire if not approved within a day
export const MAX_SENDS_PER_HOUR = 5;      // per sender account, across all users
export const MAX_BODY_CHARS = 100_000;
export const MAX_SUBJECT_CHARS = 200;

// Clamp any requested result size to the 50-row limit.
export function capRows(requested: number | undefined, fallback = 10): number {
  const n = Math.floor(Number(requested ?? fallback));
  if (!Number.isFinite(n) || n < 1) return Math.min(fallback, MAX_QUERY_ROWS);
  return Math.min(n, MAX_QUERY_ROWS);
}

// ---------------------------------------------------------------------------
// Recipient and subject
// ---------------------------------------------------------------------------

const EMAIL_PATTERN = /^[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}$/;

// Optional allowlist: EMAIL_ALLOWED_RECIPIENTS="me@gmail.com,@idxexchange.com"
function allowedRecipients(): string[] {
  return (process.env.EMAIL_ALLOWED_RECIPIENTS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function validateRecipient(to: string): string | null {
  if (!to) return "A recipient email address is required.";
  if (/[\r\n,;<>\s]/.test(to)) return "Only one plain email address is allowed per email.";
  if (to.length > 254 || !EMAIL_PATTERN.test(to)) return `"${to}" is not a valid email address.`;

  const allow = allowedRecipients();
  if (allow.length > 0) {
    const lower = to.toLowerCase();
    const ok = allow.some((entry) => (entry.startsWith("@") ? lower.endsWith(entry) : lower === entry));
    if (!ok) return `${to} is not on the allowed recipient list (EMAIL_ALLOWED_RECIPIENTS).`;
  }

  return null;
}

export function validateSubject(subject: string): string | null {
  if (!subject.trim()) return "The subject is empty.";
  if (/[\r\n]/.test(subject)) return "The subject cannot contain line breaks.";
  if (subject.length > MAX_SUBJECT_CHARS) return `The subject is longer than ${MAX_SUBJECT_CHARS} characters.`;
  return null;
}

// ---------------------------------------------------------------------------
// Secrets: never email them, never log them
// ---------------------------------------------------------------------------

const SECRET_PATTERNS: [RegExp, string][] = [
  [/\bsk-[A-Za-z0-9_-]{16,}/g, "an API key (sk-...)"],
  [/\bAIza[0-9A-Za-z_-]{30,}/g, "a Google API key"],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----/g, "a private key"],
  [/\b(password|passwd|pwd|api[_-]?key|secret|(access[_-]?|auth[_-]?)?token)\s*[:=]\s*\S+/gi, "a credential assignment"],
];

// Values of secret-looking environment variables (MYSQL_PASSWORD, EMAIL_PASSWORD, GEMINI_API_KEY, ...).
function secretEnvValues(): string[] {
  return Object.entries(process.env)
    .filter(([key, value]) => /(PASSWORD|PASS|API_KEY|SECRET|TOKEN)$/i.test(key) && value && value.length >= 6)
    .map(([, value]) => value as string);
}

export function findSecrets(text: string): string[] {
  const found = new Set<string>();

  for (const [pattern, label] of SECRET_PATTERNS) {
    pattern.lastIndex = 0;
    if (pattern.test(text)) found.add(label);
  }
  for (const value of secretEnvValues()) {
    if (text.includes(value)) found.add("a configured credential value");
  }

  return [...found];
}

export function redact(text: string): string {
  let out = text;
  for (const value of secretEnvValues()) out = out.split(value).join("[REDACTED]");
  for (const [pattern] of SECRET_PATTERNS) out = out.replace(pattern, "[REDACTED]");
  return out;
}

// ---------------------------------------------------------------------------
// Whole-draft check
// ---------------------------------------------------------------------------

export interface DraftContent {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export function checkDraftSafety(draft: DraftContent): string[] {
  const problems: string[] = [];

  const recipient = validateRecipient(draft.to);
  if (recipient) problems.push(recipient);

  const subject = validateSubject(draft.subject);
  if (subject) problems.push(subject);

  if (draft.text.length + draft.html.length > MAX_BODY_CHARS) {
    problems.push("The email body is too large.");
  }

  for (const secret of findSecrets(`${draft.subject}\n${draft.text}\n${draft.html}`)) {
    problems.push(`The email contains ${secret}.`);
  }

  return problems;
}
