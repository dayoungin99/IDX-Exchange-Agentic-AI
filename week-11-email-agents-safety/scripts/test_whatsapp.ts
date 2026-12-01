// Test suite for the Week 10 WhatsApp layer.
// Uses fake orchestrator results: no database, no Python, no Gemini, no WhatsApp connection.
// Run: node --import <tsx loader> scripts/test_whatsapp.ts

import { onWhatsAppMessage, whatsAppUserId, helpMessage, ERROR_REPLY } from "./whatsapp_handler";
import type { WhatsAppDeps } from "./whatsapp_handler";
import { formatForWhatsApp, formatListingCard, truncateForWhatsApp, WHATSAPP_MAX_CHARS, MAX_CARDS } from "./format_whatsapp";
import type { OrchestratorResult, AgentResult } from "./orchestrator";
import { closePool } from "./db";

type TestFn = () => void | Promise<void>;
const tests: [string, TestFn][] = [];
const test = (name: string, fn: TestFn) => tests.push([name, fn]);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const listing = (i: number) => ({
  L_ListingID: String(1000 + i),
  L_Address: `${i} Test Street`,
  L_City: "Irvine",
  price: 1_000_000 + i * 10_000,
  beds: 3,
  baths: "2.0",
  sqft: 1650,
  PhotoCount: 25,
  DaysOnMarket: 12,
});

const searchResult = (n: number): AgentResult => ({
  agent: "propertySearchAgent",
  response: "plain text cards",
  data: { status: "results", listings: Array.from({ length: n }, (_, i) => listing(i + 1)) },
});

const marketResult: AgentResult = {
  agent: "marketStatsAgent",
  response: "plain market text",
  data: {
    city: "San Diego",
    market_summary: { sold_count: 4620, avg_close_price: 1173090, avg_price_per_sqft: 725, avg_dom: 27.6, list_to_close_pct: 99.5 },
    median_price: 950000,
    inventory_comparison: { active_inventory: 2198, sold_volume_12_months: 4620 },
    year_over_year_trend: { year_over_year_price_change_pct: null },
    monthly_trends: [1_100_000, 1_110_000, 1_120_000, 1_180_000, 1_190_000, 1_200_000].map((p, i) => ({
      month: `2026-0${i + 3}`, sales: 500, avg_price: p, avg_dom: 25,
    })),
  },
};

const recResult: AgentResult = {
  agent: "recommendationAgent",
  response: "plain rec text",
  data: {
    targetId: "1118422731",
    targetAddress: "1461 Laurel Way",
    recommendations: [
      { listing_id: "1", address: "7464 Hillside Avenue", city: "Los Angeles", price: 5495000, similarity_score: 49.99, comp_price: 3938855, comp_count: 184, delta_pct: 39.5 },
      { listing_id: "2", address: "748 S Walnut Avenue", city: "San Dimas", price: 1565000, similarity_score: 45.81, comp_price: 0, comp_count: 0, delta_pct: null },
      { listing_id: "3", address: null, city: "Lake Arrowhead", price: 985000, similarity_score: 45.68, comp_price: 1065148, comp_count: 30, delta_pct: -7.5 },
    ],
  },
};

const single = (r: AgentResult, intent = "search"): OrchestratorResult =>
  ({ intent: intent as OrchestratorResult["intent"], agents: [r.agent], response: r.response, results: [r] });

function fakeDeps(result: OrchestratorResult | Error, log: string[] = []): WhatsAppDeps {
  return {
    orchestrate: async (message, userId) => {
      log.push(`orchestrate:${userId}:${message}`);
      if (result instanceof Error) throw result;
      return result;
    },
    clearSession: (userId) => log.push(`clear:${userId}`),
    sendTypingIndicator: async (userId) => { log.push(`typing:${userId}`); },
  };
}

// ---------------------------------------------------------------------------
// 1. Handler behavior
// ---------------------------------------------------------------------------

test("sender numbers map to one stable user ID", () => {
  assert(whatsAppUserId("+1 (555) 123-4567") === "whatsapp:15551234567", "E.164 with formatting");
  assert(whatsAppUserId("15551234567@s.whatsapp.net") === "whatsapp:15551234567", "WhatsApp JID");
});

test("typing indicator is sent before orchestration, with the sender's user ID", async () => {
  const log: string[] = [];
  await onWhatsAppMessage("Find homes in Irvine", "+15551234567", fakeDeps(single(searchResult(2)), log));

  assert(log[0] === "typing:whatsapp:15551234567", `log: ${log.join(" | ")}`);
  assert(log[1] === "orchestrate:whatsapp:15551234567:Find homes in Irvine", `log: ${log.join(" | ")}`);
});

test("orchestrator errors become a friendly reply without details", async () => {
  const reply = await onWhatsAppMessage(
    "Find homes in Irvine",
    "+15551234567",
    fakeDeps(new Error("Access denied for user 'app_user'@'localhost' (password: YES)"))
  );
  assert(reply === ERROR_REPLY, reply);
  assert(!reply.includes("password"), "error details leaked");
});

test("help / greeting returns the menu without calling agents", async () => {
  for (const msg of ["help", "Hi", "menu", "  "]) {
    const log: string[] = [];
    const reply = await onWhatsAppMessage(msg, "+15551234567", fakeDeps(single(searchResult(1)), log));
    assert(reply === helpMessage(), `"${msg}" did not return help`);
    assert(log.length === 0, `"${msg}" called the orchestrator`);
  }
});

test("reset clears only this sender's session", async () => {
  const log: string[] = [];
  const reply = await onWhatsAppMessage("start over", "+15551234567", fakeDeps(single(searchResult(1)), log));
  assert(log.join() === "clear:whatsapp:15551234567", `log: ${log.join(" | ")}`);
  assert(reply.includes("starting fresh"), reply);
});

test("media messages get a text-only notice", async () => {
  const log: string[] = [];
  const reply = await onWhatsAppMessage("<media:image>", "+15551234567", fakeDeps(single(searchResult(1)), log));
  assert(reply.includes("only read text"), reply);
  assert(log.length === 0, "media should not reach the orchestrator");
});

test("very long messages are trimmed before routing", async () => {
  const log: string[] = [];
  await onWhatsAppMessage("x".repeat(5000), "+15551234567", fakeDeps(single(searchResult(1)), log));
  const routed = log.find((l) => l.startsWith("orchestrate:"))!;
  assert(routed.length < 1100, `routed length ${routed.length}`);
});

// ---------------------------------------------------------------------------
// 2. Formatting
// ---------------------------------------------------------------------------

test("listing card shows address, price, beds/baths, sq ft, photos and days on market", () => {
  const card = formatListingCard(listing(7), "native");
  for (const part of ["*7 Test Street, Irvine*", "$1,070,000", "3 bd / 2 ba", "1,650 sq ft", "25 photos", "12 days on market"]) {
    assert(card.includes(part), `missing "${part}" in:\n${card}`);
  }
});

test("markdown style uses **bold** (OpenClaw converts it to WhatsApp bold)", () => {
  const card = formatListingCard(listing(1), "markdown");
  assert(card.includes("**1 Test Street, Irvine**"), card);
});

test(`search replies show at most ${MAX_CARDS} cards and say how many more`, () => {
  const text = formatForWhatsApp(single(searchResult(10)), "native");
  assert((text.match(/🏠/g) ?? []).length === MAX_CARDS, "wrong number of cards");
  assert(text.includes("and 5 more"), text);
});

test("follow-up questions pass through unchanged", () => {
  const followUp: AgentResult = {
    agent: "propertySearchAgent",
    response: "What is your budget?",
    data: { status: "needs_info", filters: { city: "Irvine" } },
  };
  assert(formatForWhatsApp(single(followUp)) === "What is your budget?", "question changed");
});

test("empty search results suggest loosening filters", () => {
  const text = formatForWhatsApp(single(searchResult(0)));
  assert(text.startsWith("No active listings match"), text);
});

test("market reply has median, DOM, list-to-close and a trend icon", () => {
  const text = formatForWhatsApp(single(marketResult, "market"), "native");
  for (const part of ["*San Diego market (last 12 months)*", "$950,000", "27.6 avg", "99.5%", "📈", "*rising*"]) {
    assert(text.includes(part), `missing "${part}" in:\n${text}`);
  }
});

test("recommendation reply shows match score and comp-validated price check", () => {
  const text = formatForWhatsApp(single(recResult, "recommend"), "native");
  for (const part of ["Similar to 1461 Laurel Way", "Match 50/100", "39.5% above comps (184 sales)", "no recent comps", "7.5% below comps", "Listing 3, Lake Arrowhead"]) {
    assert(text.includes(part), `missing "${part}" in:\n${text}`);
  }
});

test("mixed reply has a listings section and a market section", () => {
  const mixed: OrchestratorResult = {
    intent: "mixed",
    agents: ["propertySearchAgent", "marketStatsAgent"],
    response: "",
    results: [searchResult(3), marketResult],
  };
  const text = formatForWhatsApp(mixed, "native");

  assert(text.indexOf("*🔎 Listings*") === 0, `should start with listings:\n${text}`);
  assert(text.includes("━━━━━━━━━━"), "missing divider");
  assert(text.indexOf("📊 *San Diego market") > text.indexOf("🏠"), "market should follow listings");
});

test("RAG, email and help replies are passed through", () => {
  const rag: AgentResult = { agent: "ragAgent", response: "The knowledge agent is turned off to save Gemini tokens." };
  assert(formatForWhatsApp(single(rag, "knowledge")) === rag.response, "rag changed");

  const unknown: OrchestratorResult = { intent: "unknown", agents: [], response: "I'm not sure how to help", results: [] };
  assert(formatForWhatsApp(unknown) === "I'm not sure how to help", "help changed");
});

test(`replies never exceed ${WHATSAPP_MAX_CHARS} characters`, () => {
  const long: AgentResult = { agent: "ragAgent", response: "word ".repeat(2000) };
  const text = formatForWhatsApp(single(long, "knowledge"));
  assert(text.length <= WHATSAPP_MAX_CHARS, `length ${text.length}`);
  assert(text.endsWith("one topic at a time.)"), "missing shortened note");

  const shortText = "short";
  assert(truncateForWhatsApp(shortText) === shortText, "short text changed");
});

test("a full mixed reply with 5 listings stays within the limit", () => {
  const mixed: OrchestratorResult = {
    intent: "mixed",
    agents: ["propertySearchAgent", "marketStatsAgent"],
    response: "",
    results: [searchResult(5), marketResult],
  };
  const text = formatForWhatsApp(mixed);
  assert(text.length < WHATSAPP_MAX_CHARS && !text.includes("Message shortened"), `length ${text.length}`);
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
  await closePool();
  process.exitCode = failed ? 1 : 0;
}

main();
