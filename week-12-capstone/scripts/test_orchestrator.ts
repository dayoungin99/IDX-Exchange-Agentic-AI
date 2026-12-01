// Test suite for the Week 9 orchestrator.
// Uses mock agents and mock sessions: no database, no Python, no Gemini calls.
// Run: node --import <tsx loader> scripts/test_orchestrator.ts

import { classifyIntent } from "./classify_intent";
import type { Intent } from "./classify_intent";
import { orchestrate, formatCombinedResponse } from "./orchestrator";
import type { AgentRegistry, AgentResult, AgentContext } from "./orchestrator";
import type { UserSession } from "./session";
import { detectCity } from "./city_detection";
import { formatMarketSummary, trendDirection } from "./format_market_summary";
import type { MarketStats } from "./format_market_summary";
import { parseJsonOutput } from "./python_runner";
import { ragAgent, semanticSearchAgent, parseTopListingIds } from "./agents";
import { closePool } from "./db";

type TestFn = () => void | Promise<void>;
const tests: [string, TestFn][] = [];
const test = (name: string, fn: TestFn) => tests.push([name, fn]);

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

// ---------------------------------------------------------------------------
// Mocks
// ---------------------------------------------------------------------------

interface Call {
  agent: string;
  query: string;
  ctx: AgentContext;
}

function mockAgents(options: { delayMs?: number; failing?: string[] } = {}) {
  const calls: Call[] = [];
  const events: string[] = [];

  const make = (agent: keyof AgentRegistry) =>
    async (query: string, _userId: string, ctx: AgentContext): Promise<AgentResult> => {
      calls.push({ agent, query, ctx });
      events.push(`start:${agent}`);
      if (options.delayMs) await new Promise((r) => setTimeout(r, options.delayMs));
      events.push(`end:${agent}`);
      if (options.failing?.includes(agent)) throw new Error("database unavailable");
      return { agent, response: `${agent} reply` };
    };

  const agents: AgentRegistry = {
    propertySearchAgent: make("propertySearchAgent"),
    semanticSearchAgent: make("semanticSearchAgent"),
    marketStatsAgent: make("marketStatsAgent"),
    recommendationAgent: make("recommendationAgent"),
    ragAgent: make("ragAgent"),
    emailDraftAgent: make("emailDraftAgent"),
  };

  return { agents, calls, events };
}

const emptySession = (): UserSession => ({ conversationStep: 0 });

// ---------------------------------------------------------------------------
// 1. Intent classification
// ---------------------------------------------------------------------------

const INTENT_CASES: [string, Intent][] = [
  // search
  ["Find homes in Irvine", "search"],
  ["Show me 3-bedroom condos in Irvine under $1.5M with a pool.", "search"],
  ["Find 2 bed townhomes in Tustin under $800k", "search"],
  ["I'm looking for a single family house in Anaheim", "search"],
  // semantic (descriptions without hard filters)
  ["charming craftsman with mountain views and character", "semantic"],
  ["Modern downtown San Diego condo with city views near the water", "semantic"],
  ["Something like a quiet Spanish-style home near the park", "semantic"],
  // descriptive words + hard filters stay structured search
  ["Find modern 3 bed condos in Irvine under $1M", "search"],
  // market
  ["Is now a good time to buy in San Diego?", "market"],
  ["What is the average price per sq ft in Pasadena?", "market"],
  ["What is the median home price in Irvine?", "market"],
  ["Are prices rising in Fullerton?", "market"],
  // recommend
  ["Show me listings similar to 1118422731", "recommend"],
  ["Recommend homes like the first one", "recommend"],
  // knowledge (the three Week 8 test questions + one more)
  ["What does DOM mean?", "knowledge"],
  ["What columns are in california_sold?", "knowledge"],
  ["What is a list-to-close ratio?", "knowledge"],
  ["What's a list-to-close ratio?", "knowledge"],
  ["Define escrow", "knowledge"],
  // email
  ["Email me a market report for San Diego", "email"],
  ["Draft a summary of these listings for my client", "email"],
  // mixed
  ["Find me affordable homes in Pasadena and tell me whether prices are rising.", "mixed"],
  ["Show me condos in Irvine under $900k and the market trend there", "mixed"],
  ["Find 3 bed homes in San Diego and the median price", "mixed"],
  // unknown
  ["Hello!", "unknown"],
  ["What's the weather tomorrow?", "unknown"],
];

for (const [query, expected] of INTENT_CASES) {
  test(`classifyIntent: "${query}" -> ${expected}`, () => {
    const actual = classifyIntent(query).intent;
    assert(actual === expected, `expected ${expected}, got ${actual}`);
  });
}

test("classifyIntent: mixed query is split into search + market", () => {
  const { parts } = classifyIntent("Find me affordable homes in Pasadena and tell me whether prices are rising.");
  assert(parts.join(",") === "search,market", `parts were ${parts.join(",")}`);
});

// ---------------------------------------------------------------------------
// 2. Routing
// ---------------------------------------------------------------------------

const ROUTES: [string, keyof AgentRegistry][] = [
  ["Find homes in Irvine", "propertySearchAgent"],
  ["charming craftsman with mountain views", "semanticSearchAgent"],
  ["Is now a good time to buy in San Diego?", "marketStatsAgent"],
  ["Show me listings similar to 1118422731", "recommendationAgent"],
  ["What does DOM mean?", "ragAgent"],
  ["Email me a market report for San Diego", "emailDraftAgent"],
];

for (const [query, agent] of ROUTES) {
  test(`orchestrate routes "${query}" to ${agent} only`, async () => {
    const { agents, calls } = mockAgents();
    const result = await orchestrate(query, "u1", { agents, getSession: emptySession });

    assert(calls.length === 1, `expected 1 agent call, got ${calls.length}`);
    assert(calls[0].agent === agent, `called ${calls[0].agent}`);
    assert(calls[0].query === query, "agent did not receive the original query");
    assert(result.response === `${agent} reply`, `response was ${result.response}`);
  });
}

test("mixed query runs search and market agents in parallel and merges results", async () => {
  const { agents, calls, events } = mockAgents({ delayMs: 30 });
  const result = await orchestrate(
    "Find me affordable homes in Pasadena and tell me whether prices are rising.",
    "u1",
    { agents, getSession: emptySession }
  );

  assert(result.intent === "mixed", `intent was ${result.intent}`);
  assert(calls.map((c) => c.agent).sort().join(",") === "marketStatsAgent,propertySearchAgent", "wrong agents");
  // Both agents started before either finished => they ran concurrently.
  assert(events[0].startsWith("start:") && events[1].startsWith("start:"), `events: ${events.join(" ")}`);
  assert(calls.every((c) => c.ctx.intent === "mixed"), "agents should be told the intent is mixed");
  assert(result.response.includes("=== Listings ===") && result.response.includes("=== Market Trends ==="), "missing sections");
  assert(
    result.response.indexOf("propertySearchAgent reply") < result.response.indexOf("marketStatsAgent reply"),
    "listings should come before market trends"
  );
});

test("mixed query still answers when one agent fails", async () => {
  const { agents } = mockAgents({ failing: ["marketStatsAgent"] });
  const result = await orchestrate("Find 3 bed homes in San Diego and the median price", "u1", {
    agents,
    getSession: emptySession,
  });

  assert(result.response.includes("propertySearchAgent reply"), "search result missing");
  assert(result.response.includes("marketStatsAgent hit an error: database unavailable"), "error note missing");
});

test("single agent failure returns a friendly error instead of throwing", async () => {
  const { agents } = mockAgents({ failing: ["ragAgent"] });
  const result = await orchestrate("What does DOM mean?", "u1", { agents, getSession: emptySession });
  assert(result.response.startsWith("Sorry, the ragAgent hit an error"), result.response);
});

test("unknown intent returns help text and calls no agent", async () => {
  const { agents, calls } = mockAgents();
  const result = await orchestrate("Hello!", "u1", { agents, getSession: emptySession });

  assert(calls.length === 0, "no agent should be called");
  assert(result.response.startsWith("I'm not sure how to help"), result.response);
});

test("short reply continues an in-progress search (multi-turn)", async () => {
  const { agents, calls } = mockAgents();
  const session = (): UserSession => ({ conversationStep: 0, city: "Irvine", lastAsked: "maxPrice" });

  for (const reply of ["Under $1.2M", "1.2 million", "3", "any"]) {
    calls.length = 0;
    await orchestrate(reply, "u1", { agents, getSession: session });
    assert(calls.length === 1 && calls[0].agent === "propertySearchAgent", `"${reply}" was not routed to search`);
  }
});

test("answers to each follow-up question are routed to search", async () => {
  const { agents, calls } = mockAgents();
  const cases: [NonNullable<UserSession["lastAsked"]>, string][] = [
    ["city", "Newport Beach"],
    ["type", "single family"],
    ["type", "no preference"],
    ["beds", "2+"],
  ];

  for (const [lastAsked, reply] of cases) {
    calls.length = 0;
    await orchestrate(reply, "u1", { agents, getSession: () => ({ conversationStep: 0, city: "Irvine", lastAsked }) });
    assert(calls[0]?.agent === "propertySearchAgent", `"${reply}" (answering ${lastAsked}) was not routed to search`);
  }
});

test("greetings and unrelated messages do not hijack a pending follow-up", async () => {
  const { agents, calls } = mockAgents();
  const session = (): UserSession => ({ conversationStep: 0, city: "Irvine", lastAsked: "type" });

  for (const reply of ["Hello", "thanks!", "What's the weather tomorrow?"]) {
    calls.length = 0;
    const result = await orchestrate(reply, "u1", { agents, getSession: session });
    assert(calls.length === 0, `"${reply}" was routed to ${calls[0]?.agent}`);
    assert(result.intent === "unknown", `"${reply}" intent was ${result.intent}`);
  }
});

test("refinement after results ('make it under $1M') goes back to search", async () => {
  const { agents, calls } = mockAgents();
  const session = (): UserSession => ({ conversationStep: 0, city: "Irvine", lastAsked: null });

  await orchestrate("make it under $1M", "u1", { agents, getSession: session });
  assert(calls[0]?.agent === "propertySearchAgent", "refinement not routed to search");
});

// ---------------------------------------------------------------------------
// 3. Helpers
// ---------------------------------------------------------------------------

test("formatCombinedResponse returns a single result unchanged", () => {
  const text = formatCombinedResponse([{ agent: "ragAgent", response: "DOM means Days on Market." }]);
  assert(text === "DOM means Days on Market.", text);
});

test("detectCity prefers the longest match and ignores trailing text", () => {
  const cities = ["Diego", "San Diego", "Pasadena", "Irvine"];
  assert(detectCity("Is now a good time to buy in San Diego?", cities) === "San Diego", "San Diego");
  assert(detectCity("affordable homes in pasadena and tell me more", cities) === "Pasadena", "Pasadena");
  assert(detectCity("Hello there", cities) === null, "no city");
});

const SAMPLE_STATS_JSON =
  '{"city": "San Diego", "market_summary": {"City": "San Diego", "sold_count": 4620, "avg_close_price": 1173090.0, ' +
  '"avg_price_per_sqft": 725.0, "avg_dom": 27.6, "list_to_close_pct": 99.5}, "median_price": 950000.0, ' +
  '"inventory_comparison": {"active_inventory": 2198, "sold_volume_12_months": 4620}, ' +
  '"year_over_year_trend": {"year_over_year_price_change_pct": null}, "monthly_trends": [' +
  '{"month": "2026-03", "sales": 319, "avg_price": 1130853.0, "avg_dom": 29.6, "price_change_pct": NaN}, ' +
  '{"month": "2026-04", "sales": 812, "avg_price": 1161922.0, "avg_dom": 26.9, "price_change_pct": 2.7}, ' +
  '{"month": "2026-05", "sales": 781, "avg_price": 1170292.0, "avg_dom": 24.1, "price_change_pct": 0.7}, ' +
  '{"month": "2026-06", "sales": 819, "avg_price": 1251019.0, "avg_dom": 26.8, "price_change_pct": 6.9}, ' +
  '{"month": "2026-07", "sales": 824, "avg_price": 1142675.0, "avg_dom": 29.5, "price_change_pct": -8.7}, ' +
  '{"month": "2026-08", "sales": 736, "avg_price": 1176734.0, "avg_dom": 28.4, "price_change_pct": 3.0}]}';

test("parseJsonOutput accepts Python's NaN", () => {
  const stats = parseJsonOutput<MarketStats>(SAMPLE_STATS_JSON);
  assert(stats.median_price === 950000, "median not parsed");
});

test("formatMarketSummary reports median, DOM, list-to-close and trend", () => {
  const text = formatMarketSummary(parseJsonOutput<MarketStats>(SAMPLE_STATS_JSON));

  for (const expected of ["$950,000", "27.6 days", "99.5%", "Price trend (2026-03 to 2026-08)", "Year-over-year: not available"]) {
    assert(text.includes(expected), `missing "${expected}" in:\n${text}`);
  }
});

test("trendDirection labels rising, falling and flat", () => {
  const months = (prices: number[]) => prices.map((p, i) => ({ month: `m${i}`, sales: 1, avg_price: p, avg_dom: 1 }));
  assert(trendDirection(months([100, 100, 110, 110]))?.label === "rising", "rising");
  assert(trendDirection(months([110, 110, 100, 100]))?.label === "falling", "falling");
  assert(trendDirection(months([100, 101, 100, 101]))?.label === "roughly flat", "flat");
  assert(trendDirection(months([100])) === null, "too few months");
});

test("formatMarketSummary handles a city with no data", () => {
  const stats = parseJsonOutput<MarketStats>(
    '{"city": "Nowhereville", "market_summary": null, "median_price": null, ' +
      '"inventory_comparison": {"active_inventory": 0, "sold_volume_12_months": 0}, ' +
      '"year_over_year_trend": {"year_over_year_price_change_pct": null}, "monthly_trends": []}'
  );
  assert(formatMarketSummary(stats).startsWith("No residential sales data found for Nowhereville"), "no-data message");
});

// ---------------------------------------------------------------------------
// 4. Safety
// ---------------------------------------------------------------------------

test("ragAgent does not call Gemini unless ALLOW_GEMINI=1", async () => {
  const saved = process.env.ALLOW_GEMINI;
  delete process.env.ALLOW_GEMINI;

  try {
    const result = await ragAgent("What does DOM mean?");
    assert(result.response.includes("turned off to save Gemini tokens"), result.response);
  } finally {
    if (saved !== undefined) process.env.ALLOW_GEMINI = saved;
  }
});

test("semanticSearchAgent does not call Gemini unless ALLOW_GEMINI=1", async () => {
  const saved = process.env.ALLOW_GEMINI;
  delete process.env.ALLOW_GEMINI;

  try {
    const result = await semanticSearchAgent("charming craftsman with mountain views", "u1");
    assert(result.response.includes("turned off to save tokens"), result.response);
  } finally {
    if (saved !== undefined) process.env.ALLOW_GEMINI = saved;
  }
});

test("parseTopListingIds reads the Week 6 script output", () => {
  const ids = parseTopListingIds("Top 5 listing IDs: ['1087995952', '1021120822', '1136945914']\n");
  assert(ids.join(",") === "1087995952,1021120822,1136945914", ids.join(","));
  assert(parseTopListingIds("No cached active listings. Build the cache first.").length === 0, "no ids");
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
