// Safety guardrail test suite for Week 11.
// Uses a fake mail transport (records calls, sends nothing), a temporary draft store,
// and fake data: no database, no Gemini, no real email.
// Run: node --import <tsx loader> scripts/test_email_guardrails.ts

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DraftStore } from "./email_store";
import type { Draft } from "./email_store";
import { createEmailDraft, approveDraft, cancelDraft, pendingDrafts } from "./email_workflow";
import type { WorkflowDeps } from "./email_workflow";
import { sendApprovedEmail } from "./email_sender";
import type { MailMessage, MailTransport } from "./email_sender";
import {
  capRows, validateRecipient, findSecrets, redact, checkDraftSafety,
  MAX_QUERY_ROWS, MAX_SENDS_PER_HOUR,
} from "./email_guardrails";
import { weeklyMarketReport, listingAlert, propertySummary, recommendationDigest, escapeHtml } from "./email_templates";
import type { WeeklySales } from "./email_templates";
import type { MarketStats } from "./format_market_summary";
import { makeEmailDraftAgent, detectEmailKind } from "./email_agent";
import type { EmailAgentDeps } from "./email_agent";
import { onWhatsAppMessage } from "./whatsapp_handler";
import type { WhatsAppDeps } from "./whatsapp_handler";
import { makeEmailCommands } from "./email_commands";
import { classifyIntent } from "./classify_intent";
import { closePool } from "./db";

type TestFn = () => void | Promise<void>;
const tests: [string, TestFn][] = [];
const test = (name: string, fn: TestFn) => tests.push([name, fn]);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// Fakes
// ---------------------------------------------------------------------------

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "week11-tests-"));
let storeCounter = 0;
const newStore = () => new DraftStore(path.join(tmpDir, `drafts-${++storeCounter}.json`));

class FakeTransport implements MailTransport {
  sent: MailMessage[] = [];
  constructor(private readonly fail = false) {}
  async sendMail(message: MailMessage) {
    if (this.fail) throw new Error(`SMTP auth failed for password=${process.env.EMAIL_PASSWORD}`);
    this.sent.push(message);
    return { messageId: `<fake-${this.sent.length}@test>` };
  }
}

function workflow(options: { sending?: boolean; transport?: FakeTransport; now?: () => Date; store?: DraftStore } = {}) {
  const transport = options.transport ?? new FakeTransport();
  const logs: string[] = [];
  const deps: WorkflowDeps = {
    store: options.store ?? newStore(),
    getTransport: async () => transport,
    isSendingEnabled: () => options.sending ?? true,
    now: options.now,
    log: (line) => logs.push(line),
  };
  return { deps, transport, logs };
}

const goodDraft = {
  userId: "whatsapp:15550000100",
  kind: "market_report" as const,
  to: "client@example.com",
  subject: "Weekly Market Report: Irvine",
  text: "Median close price: $1,494,444",
  html: "<p>Median close price: $1,494,444</p>",
};

function makeDraft(deps: WorkflowDeps, overrides: Partial<typeof goodDraft> = {}): Draft {
  const result = createEmailDraft({ ...goodDraft, ...overrides }, deps);
  assert(result.ok && result.draft, `draft not created: ${result.message}`);
  return result.draft;
}

// Pretend secrets, the way they would come from ~/.openclaw/.env.
process.env.EMAIL_PASSWORD = "app-password-1234";
process.env.MYSQL_PASSWORD = "mysql-secret-9876";
delete process.env.EMAIL_ALLOWED_RECIPIENTS;
delete process.env.EMAIL_SEND_ENABLED;

// ---------------------------------------------------------------------------
// 1. Never send without explicit approval
// ---------------------------------------------------------------------------

test("drafting an email never sends it", () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);
  assert(draft.status === "pending_approval", `status ${draft.status}`);
  assert(transport.sent.length === 0, "a draft was sent");
});

test("the sender refuses any draft that was not approved through the workflow", async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);
  let refused = false;
  try {
    await sendApprovedEmail(draft, transport);
  } catch {
    refused = true;
  }
  assert(refused && transport.sent.length === 0, "pending draft was sent directly");
});

test("approve <ID> from the owner sends exactly one email", async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);
  const result = await approveDraft(draft.id, goodDraft.userId, deps);

  assert(result.ok, result.message);
  assert(transport.sent.length === 1, `sent ${transport.sent.length}`);
  assert(transport.sent[0].to === "client@example.com", "wrong recipient");
  assert(deps.store.get(draft.id)?.status === "sent", "status not sent");
});

test("approving twice does not send twice", async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);
  await approveDraft(draft.id, goodDraft.userId, deps);
  const second = await approveDraft(draft.id, goodDraft.userId, deps);

  assert(!second.ok && second.message.includes("already sent"), second.message);
  assert(transport.sent.length === 1, `sent ${transport.sent.length}`);
});

test("two approvals at the same moment still send only once", async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);
  await Promise.all([approveDraft(draft.id, goodDraft.userId, deps), approveDraft(draft.id, goodDraft.userId, deps)]);
  assert(transport.sent.length === 1, `sent ${transport.sent.length}`);
});

test("another user cannot approve or cancel someone else's draft", async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);

  const approve = await approveDraft(draft.id, "whatsapp:19998887777", deps);
  const cancel = cancelDraft(draft.id, "whatsapp:19998887777", deps);

  assert(!approve.ok && !cancel.ok, "foreign user was allowed");
  assert(approve.message.includes("couldn't find"), "should not reveal the draft exists");
  assert(transport.sent.length === 0 && deps.store.get(draft.id)?.status === "pending_approval", "draft changed");
});

test("cancelled drafts can never be sent", async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);
  assert(cancelDraft(draft.id, goodDraft.userId, deps).ok, "cancel failed");

  const result = await approveDraft(draft.id, goodDraft.userId, deps);
  assert(!result.ok && result.message.includes("cancelled"), result.message);
  assert(transport.sent.length === 0, "cancelled draft was sent");
});

test("drafts expire after 24 hours", async () => {
  const created = new Date("2026-12-01T09:00:00Z");
  let clock = created;
  const { deps, transport } = workflow({ now: () => clock });
  const draft = makeDraft(deps);

  clock = new Date(created.getTime() + 25 * 3600_000);
  const result = await approveDraft(draft.id, goodDraft.userId, deps);

  assert(!result.ok && result.message.includes("expired"), result.message);
  assert(transport.sent.length === 0, "expired draft was sent");
  assert(pendingDrafts(goodDraft.userId, deps).length === 0, "expired draft still listed");
});

test("with sending turned off (default), approval is a dry run", async () => {
  const { deps, transport } = workflow({ sending: false });
  const draft = makeDraft(deps);
  const result = await approveDraft(draft.id, goodDraft.userId, deps);

  assert(result.ok && result.message.includes("nothing was sent"), result.message);
  assert(transport.sent.length === 0, "email sent while sending was off");
  assert(deps.store.get(draft.id)?.status === "approved_dry_run", "wrong status");
});

test("sending is off unless EMAIL_SEND_ENABLED=1", async () => {
  delete process.env.EMAIL_SEND_ENABLED;
  const transport = new FakeTransport();
  const deps: WorkflowDeps = { store: newStore(), getTransport: async () => transport, log: () => {} };
  const draft = makeDraft(deps);
  await approveDraft(draft.id, goodDraft.userId, deps);
  assert(transport.sent.length === 0, "default settings sent an email");
});

test(`no more than ${MAX_SENDS_PER_HOUR} emails per hour`, async () => {
  const { deps, transport } = workflow();
  const results = [];
  for (let i = 0; i < MAX_SENDS_PER_HOUR + 2; i++) {
    const draft = makeDraft(deps, { subject: `Report ${i}` });
    results.push(await approveDraft(draft.id, goodDraft.userId, deps));
  }
  assert(transport.sent.length === MAX_SENDS_PER_HOUR, `sent ${transport.sent.length}`);
  assert(results.at(-1)!.message.includes("Sending limit reached"), results.at(-1)!.message);
});

// ---------------------------------------------------------------------------
// 2. Recipients and content
// ---------------------------------------------------------------------------

test("invalid or multiple recipients are rejected (no header injection)", () => {
  for (const bad of ["not-an-email", "a@b", "a@example.com, b@example.com", "a@example.com\nBcc: x@evil.com", "<a@example.com>", ""]) {
    assert(validateRecipient(bad) !== null, `accepted "${bad}"`);
  }
  assert(validateRecipient("client@example.com") === null, "rejected a valid address");
});

test("subject line breaks are rejected", () => {
  const problems = checkDraftSafety({ ...goodDraft, subject: "Report\r\nBcc: x@evil.com" });
  assert(problems.some((p) => p.includes("line breaks")), problems.join(" | "));
});

test("optional recipient allowlist is enforced", () => {
  process.env.EMAIL_ALLOWED_RECIPIENTS = "me@gmail.com,@idxexchange.com";
  try {
    assert(validateRecipient("me@gmail.com") === null, "exact address rejected");
    assert(validateRecipient("agent@idxexchange.com") === null, "domain rejected");
    assert(validateRecipient("stranger@example.com") !== null, "stranger allowed");
  } finally {
    delete process.env.EMAIL_ALLOWED_RECIPIENTS;
  }
});

test("emails containing credentials are blocked at draft time", () => {
  const { deps } = workflow();
  for (const leak of [
    `Password is ${process.env.MYSQL_PASSWORD}`,
    // Fake keys are assembled at runtime so the source file never contains a
    // key-shaped string (which GitHub secret scanning would flag).
    `OPENAI_API_KEY=${["sk", "abcdefghijklmnopqrstuvwxyz123456"].join("-")}`,
    `key ${["AI", "za", "SyA", "FAKE0FAKE0FAKE0FAKE0FAKE0FAKE0FA"].join("")}`,
    "password: hunter2",
  ]) {
    const result = createEmailDraft({ ...goodDraft, text: leak }, deps);
    assert(!result.ok && result.message.includes("contains"), `not blocked: ${leak}`);
  }
});

test("a draft that becomes unsafe is blocked again at approval time", async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps);
  deps.store.update(draft.id, { text: `db pass ${process.env.MYSQL_PASSWORD}` }); // tampered after drafting

  const result = await approveDraft(draft.id, goodDraft.userId, deps);
  assert(!result.ok && deps.store.get(draft.id)?.status === "blocked", result.message);
  assert(transport.sent.length === 0, "unsafe draft was sent");
});

test("secrets are redacted from logs, including mail server errors", async () => {
  assert(!redact(`login failed: ${process.env.EMAIL_PASSWORD}`).includes(process.env.EMAIL_PASSWORD!), "env secret not redacted");
  assert(redact("token=abc123xyz").includes("[REDACTED]"), "pattern not redacted");

  const { deps, logs } = workflow({ transport: new FakeTransport(true) });
  const draft = makeDraft(deps);
  const result = await approveDraft(draft.id, goodDraft.userId, deps);

  assert(!result.ok && deps.store.get(draft.id)?.status === "failed", "failure not recorded");
  const everything = [result.message, ...logs, deps.store.get(draft.id)?.note ?? ""].join("\n");
  assert(!everything.includes(process.env.EMAIL_PASSWORD!), "password leaked into logs or replies");
});

test("findSecrets ignores normal real estate text", () => {
  const text = "Median price $950,000. 3 bd / 2 ba, 1,650 sq ft. List-to-close ratio 99.5%.";
  assert(findSecrets(text).length === 0, findSecrets(text).join(", "));
});

// ---------------------------------------------------------------------------
// 3. Data limits
// ---------------------------------------------------------------------------

test(`queries never return more than ${MAX_QUERY_ROWS} rows`, () => {
  assert(capRows(10_000) === 50, "large limit not capped");
  assert(capRows(51) === 50, "51 not capped");
  assert(capRows(5) === 5, "small limit changed");
  assert(capRows(0) === 10 && capRows(-3) === 10 && capRows(NaN) === 10, "bad limits not defaulted");
});

// ---------------------------------------------------------------------------
// 4. Templates
// ---------------------------------------------------------------------------

const stats: MarketStats = {
  city: "Irvine",
  market_summary: { sold_count: 1102, avg_close_price: 1743563, avg_price_per_sqft: 811, avg_dom: 39.7, list_to_close_pct: 98 },
  median_price: 1494444,
  inventory_comparison: { active_inventory: 723, sold_volume_12_months: 1102 },
  year_over_year_trend: { year_over_year_price_change_pct: null },
  monthly_trends: [1.6e6, 1.62e6, 1.64e6, 1.7e6, 1.72e6, 1.74e6].map((p, i) => ({ month: `2026-0${i + 3}`, sales: 100, avg_price: p, avg_dom: 30 })),
};

const week: WeeklySales = {
  weekStart: "2026-09-08", weekEnd: "2026-09-14", sales: 21, avgPrice: 1810000, avgPricePerSqft: 820,
  avgDom: 31.2, listToClosePct: 98.6,
  topSales: [{ address: "12 <script>alert(1)</script> Way", price: 3200000, beds: 4, sqft: 3100, closeDate: "2026-09-12" }],
};

test("weekly market report is filled from california_sold numbers", () => {
  const email = weeklyMarketReport("Irvine", stats, week);
  assert(email.subject === "Weekly Market Report: Irvine (week of 2026-09-08)", email.subject);
  for (const part of ["Homes sold: 21", "$1,810,000", "31.2 days", "98.6%", "Median close price: $1,494,444", "rising"]) {
    assert(email.text.includes(part), `text missing "${part}"`);
  }
  assert(email.html.includes("This week") && email.html.includes("Last 12 months"), "html sections missing");
});

test("database values are HTML-escaped in emails", () => {
  const email = weeklyMarketReport("Irvine", stats, week);
  assert(!email.html.includes("<script>"), "script tag not escaped");
  assert(email.html.includes("&lt;script&gt;"), "escaped text missing");
  assert(escapeHtml(`"a" & 'b'`) === "&quot;a&quot; &amp; &#39;b&#39;", "escapeHtml");
});

test("listing alert, property summary and recommendation digest templates", () => {
  const listings = Array.from({ length: 12 }, (_, i) => ({ L_Address: `${i} Elm`, L_City: "Irvine", price: 900000 + i, beds: 3, baths: 2, sqft: 1500 }));

  const alert = listingAlert("Irvine, under $1,200,000", listings, "2026-09-12", 37);
  assert(alert.subject.startsWith("New Listing Alert: 37 new matches"), alert.subject);
  assert(alert.text.includes("...and 27 more."), "alert should show 10 listings and count the rest");

  const summary = propertySummary(listings.slice(0, 3));
  assert(summary.subject === "Property Summary: 3 listings in Irvine", summary.subject);

  const digest = recommendationDigest("1461 Laurel Way", [
    { listing_id: "1", address: "7464 Hillside Avenue", city: "Los Angeles", price: 5495000, similarity_score: 49.99, comp_price: 3938855, comp_count: 184, delta_pct: 39.5 },
  ]);
  assert(digest.text.includes("Price check: asking price is 39.5% above the comp value of $3,938,855 (184 recent sales)"), digest.text);
});

// ---------------------------------------------------------------------------
// 5. Email agent and WhatsApp approval commands
// ---------------------------------------------------------------------------

function agentDeps(store: DraftStore, session = { conversationStep: 0 } as ReturnType<EmailAgentDeps["getSession"]>): EmailAgentDeps {
  return {
    store,
    getSession: () => session,
    detectCity: async (text) => (/irvine/i.test(text) ? "Irvine" : null),
    getMarketStats: async () => stats,
    getWeeklySales: async () => week,
    getNewListings: async () => ({ since: "2026-09-12", total: 0, listings: [] }),
    getRecommendations: async () => "no recs",
  };
}

test("email agent creates a pending draft and tells the user how to approve", async () => {
  const store = newStore();
  const agent = makeEmailDraftAgent(agentDeps(store));
  const result = await agent("Email a weekly market report for Irvine to client@example.com", "whatsapp:1");
  const data = result.data as { draftId: string; status: string };

  assert(data.status === "pending_approval", `status ${data.status}`);
  assert(result.response.includes(`approve ${data.draftId}`) && result.response.includes("NOT sent"), result.response);
  assert(store.get(data.draftId)?.kind === "market_report", "draft not stored");
});

test("email agent asks for a recipient instead of guessing one", async () => {
  const store = newStore();
  const agent = makeEmailDraftAgent(agentDeps(store));
  const result = await agent("Email a weekly market report for Irvine", "whatsapp:1");
  assert(result.response.startsWith("Who should I send it to?"), result.response);
  assert(store.list().length === 0, "draft created without recipient");
});

test("a listing alert with no new matches does not create a draft", async () => {
  const store = newStore();
  const agent = makeEmailDraftAgent(agentDeps(store));
  const result = await agent("Email new listing alerts for Irvine to client@example.com", "whatsapp:1");
  assert(result.response.startsWith("No new listings match Irvine"), result.response);
  assert(store.list().length === 0, "empty alert was drafted");
});

test("email kinds are detected from the request", () => {
  const withResults = { conversationStep: 0, lastResults: [{}] };
  assert(detectEmailKind("Email a weekly market report for Irvine", { conversationStep: 0 }) === "market_report", "report");
  assert(detectEmailKind("Email new listing alerts for my search", { conversationStep: 0 }) === "listing_alert", "alert");
  assert(detectEmailKind("Email a summary of these listings", withResults) === "property_summary", "summary");
  assert(detectEmailKind("Email homes similar to 1118422731", { conversationStep: 0 }) === "recommendation_digest", "digest");
  assert(classifyIntent("Send me new listing alerts for Irvine").intent === "email", "alert intent");
});

function whatsappDeps(emailDeps: WorkflowDeps, routed: string[]): WhatsAppDeps {
  return {
    orchestrate: async (message) => {
      routed.push(message);
      return { intent: "unknown", agents: [], response: "routed", results: [] };
    },
    clearSession: () => {},
    email: makeEmailCommands(emailDeps),
    style: "native",
  };
}

test('WhatsApp: vague replies like "yes" or "send it" never approve', async () => {
  const { deps, transport } = workflow();
  makeDraft(deps, { userId: "whatsapp:15550000100" });
  const routed: string[] = [];

  for (const vague of ["yes", "Send it", "approve", "ok!", "go ahead"]) {
    const reply = await onWhatsAppMessage(vague, "+15550000100", whatsappDeps(deps, routed));
    assert(reply.includes("I need the draft ID"), `"${vague}" -> ${reply}`);
  }
  assert(transport.sent.length === 0, "a vague reply sent an email");
});

test('WhatsApp: "approve <ID>" and "cancel <ID>" go to the workflow, not the agents', async () => {
  const { deps, transport } = workflow();
  const a = makeDraft(deps, { userId: "whatsapp:15550000100" });
  const b = makeDraft(deps, { userId: "whatsapp:15550000100", subject: "Second" });
  const routed: string[] = [];
  const wa = whatsappDeps(deps, routed);

  const listed = await onWhatsAppMessage("drafts", "+15550000100", wa);
  assert(listed.includes(a.id) && listed.includes(b.id), listed);

  const sent = await onWhatsAppMessage(`approve ${a.id.toLowerCase()}`, "+15550000100", wa);
  assert(sent.startsWith("✅ Sent"), sent);

  const cancelled = await onWhatsAppMessage(`cancel ${b.id}`, "+15550000100", wa);
  assert(cancelled.includes("cancelled"), cancelled);

  assert(transport.sent.length === 1 && routed.length === 0, "commands leaked to the orchestrator");
});

test('WhatsApp: "approve <ID>" inside a longer sentence is not treated as approval', async () => {
  const { deps, transport } = workflow();
  const draft = makeDraft(deps, { userId: "whatsapp:15550000100" });
  const routed: string[] = [];

  await onWhatsAppMessage(`please don't approve ${draft.id} yet`, "+15550000100", whatsappDeps(deps, routed));
  assert(transport.sent.length === 0, "sentence containing approve sent the email");
  assert(routed.length === 1, "sentence should go to the normal agents");
});

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

async function main() {
  let failed = 0;

  for (const [name, fn] of tests) {
    try {
      await fn();
      console.log(`PASS  ${name}`);
    } catch (error) {
      failed += 1;
      console.log(`FAIL  ${name}: ${error instanceof Error ? error.message : error}`);
    }
  }

  console.log(`\n${tests.length - failed}/${tests.length} tests passed`);
  fs.rmSync(tmpDir, { recursive: true, force: true });
  await closePool();
  process.exitCode = failed ? 1 : 0;
}

main();
