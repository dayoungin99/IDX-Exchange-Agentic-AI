// The five specialized agents the orchestrator routes to.
// Each one wraps the work from an earlier week:
//   propertySearchAgent  -> Weeks 2-4 (TypeScript, rets_property)
//   marketStatsAgent     -> Week 5 (Python, california_sold)
//   recommendationAgent  -> Week 7 (Python, cached Week 6 embeddings + comps)
//   semanticSearchAgent  -> Week 6 (Python, Gemini query embedding) — disabled unless ALLOW_GEMINI=1
//   ragAgent             -> Week 8 (Python, Gemini) — disabled unless ALLOW_GEMINI=1
//   emailDraftAgent      -> Week 11 email drafts; sent only after "approve <ID>"

import fs from "node:fs";
import type { AgentContext, AgentRegistry, AgentResult } from "./orchestrator";
import { conversationalSearch } from "./conversational_search";
import { searchActiveListings } from "./active_listings";
import type { ListingRow } from "./active_listings";
import { parsePropertyQuery } from "./parse_property_query";
import { formatPropertyCards } from "./format_property_cards";
import { getSession, updateSession, clearSession } from "./session";
import { query } from "./db";
import { loadKnownCities, detectCity } from "./city_detection";
import { formatMarketSummary } from "./format_market_summary";
import type { MarketStats } from "./format_market_summary";
import { runPython, parseJsonOutput, submissionPath } from "./python_runner";
import { makeEmailDraftAgent } from "./email_agent";
import { DraftStore } from "./email_store";
import { getWeeklySales, getNewListings } from "./email_data";
import type { RecommendationSummary } from "./email_templates";

const WEEK5_PYTHON = submissionPath("week-05-market-statistics-agent/.venv/bin/python");
const WEEK5_SCRIPT = submissionPath("week-05-market-statistics-agent/market-statistics/scripts/run_market_stats.py");
const WEEK6_PYTHON = submissionPath("week-06-embedding-vector-search/.venv/bin/python");
const WEEK6_CACHE = submissionPath("week-06-embedding-vector-search/embedding_cache.json");
const WEEK6_SCRIPT = submissionPath("week-06-embedding-vector-search/embedding_search.py");
const WEEK7_SCRIPT = submissionPath("week-07-recommendation-engine/recommendation_engine.py");
const WEEK8_SCRIPT = submissionPath("week-08-rag-pipeline/run_rag.py");

const MIXED_RESULT_LIMIT = 5;

// Keep only what later agents need, so sessions.json stays small.
function summarizeListings(listings: ListingRow[]): ListingRow[] {
  return listings.map((l) => ({
    L_ListingID: String(l.L_ListingID),
    L_Address: l.L_Address,
    L_City: l.L_City,
    price: l.price,
    beds: l.beds,
    baths: l.baths,
    sqft: l.sqft,
  }));
}

async function cityFrom(text: string, userId: string): Promise<string | null> {
  const city = detectCity(text, await loadKnownCities());
  return city ?? getSession(userId).city ?? null;
}

// ---------------------------------------------------------------------------
// 1. Property search (rets_property)
// ---------------------------------------------------------------------------

export async function propertySearchAgent(
  text: string,
  userId: string,
  ctx: AgentContext
): Promise<AgentResult> {
  if (ctx.intent !== "mixed") {
    // Normal search: the Week 4 multi-turn conversation (asks follow-up questions).
    const result = await conversationalSearch(userId, text);

    if (result.status === "results") {
      updateSession(userId, { lastResults: summarizeListings(result.listings ?? []) });
    }

    return { agent: "propertySearchAgent", response: result.message, data: result };
  }

  // Mixed query: return listings right away using whatever filters were given.
  const city = detectCity(text, await loadKnownCities());
  if (!city) {
    return { agent: "propertySearchAgent", response: "Which city should I search for listings?" };
  }

  const filters = { ...(await parsePropertyQuery(text)), city };
  const listings = await searchActiveListings(filters, 1, MIXED_RESULT_LIMIT);

  // Start a fresh search session for this city so follow-ups ("make it under $1M") refine it
  // right away. Filters the user did not give count as "no preference", so the Week 4
  // conversation does not go back to asking for them.
  clearSession(userId);
  const saved = Object.fromEntries(Object.entries(filters).filter(([, v]) => v !== null && v !== undefined));
  const skipped = (["maxPrice", "type", "beds"] as const).filter((f) => filters[f] === null || filters[f] === undefined);
  updateSession(userId, { ...saved, skipped: [...skipped], lastResults: summarizeListings(listings), lastAsked: null });

  const header = filters.maxPrice
    ? `Active listings in ${city} under $${filters.maxPrice.toLocaleString("en-US")} (lowest price first):`
    : `Most affordable active listings in ${city}:`;

  return {
    agent: "propertySearchAgent",
    response: `${header}\n\n${formatPropertyCards(listings)}`,
    data: { filters, listings },
  };
}

// ---------------------------------------------------------------------------
// 2. Market statistics (california_sold) — runs the Week 5 script
// ---------------------------------------------------------------------------

export async function getMarketStats(city: string): Promise<MarketStats> {
  const stdout = await runPython(WEEK5_PYTHON, WEEK5_SCRIPT, [city]);
  return parseJsonOutput<MarketStats>(stdout);
}

export async function marketStatsAgent(text: string, userId: string): Promise<AgentResult> {
  const city = await cityFrom(text, userId);

  if (!city) {
    return { agent: "marketStatsAgent", response: "Which California city would you like market statistics for?" };
  }

  const stats = await getMarketStats(city);
  return { agent: "marketStatsAgent", response: formatMarketSummary(stats), data: stats };
}

// ---------------------------------------------------------------------------
// 3. Recommendations — runs the Week 7 script (uses cached embeddings only, no API calls)
// ---------------------------------------------------------------------------

interface Recommendation {
  listing_id: string;
  city: string;
  price: number;
  similarity_score: number;
  comp_price: number;
  comp_count: number;
  delta_pct: number | null;
}

let cachedEmbeddingIds: Set<string> | null = null;

function embeddedListingIds(): Set<string> {
  if (!cachedEmbeddingIds) {
    cachedEmbeddingIds = new Set(Object.keys(JSON.parse(fs.readFileSync(WEEK6_CACHE, "utf-8"))));
  }
  return cachedEmbeddingIds;
}

function pickTargetListing(text: string, userId: string): { id: string | null; reason?: string } {
  const embedded = embeddedListingIds();
  const explicit = text.match(/\b\d{8,12}\b/)?.[0];

  if (explicit) {
    return embedded.has(explicit)
      ? { id: explicit }
      : { id: null, reason: `Listing ${explicit} does not have a cached embedding yet.` };
  }

  const lastResults = getSession(userId).lastResults ?? [];
  if (lastResults.length === 0) {
    return { id: null, reason: "Search for a property first, or give me a listing ID." };
  }

  const match = lastResults.find((l) => embedded.has(String(l.L_ListingID)));
  return match
    ? { id: String(match.L_ListingID) }
    : { id: null, reason: "None of your last search results have a cached embedding yet." };
}

export async function recommendationAgent(text: string, userId: string): Promise<AgentResult> {
  const target = pickTargetListing(text, userId);

  if (!target.id) {
    return {
      agent: "recommendationAgent",
      response:
        `${target.reason} Recommendations currently work for the ${embeddedListingIds().size} listings ` +
        "with cached embeddings (Week 6), for example listing 1118422731.",
    };
  }

  const stdout = await runPython(WEEK6_PYTHON, WEEK7_SCRIPT, [target.id]);
  const recs = parseJsonOutput<Recommendation[]>(stdout);

  if (recs.length === 0) {
    return { agent: "recommendationAgent", response: `No similar listings found for ${target.id}.` };
  }

  // Add street addresses for readability.
  const ids = [target.id, ...recs.map((r) => r.listing_id)];
  const rows = await query<{ L_ListingID: string; L_Address: string }>(
    `SELECT L_ListingID, L_Address FROM rets_property WHERE L_ListingID IN (${ids.map(() => "?").join(",")})`,
    ids
  );
  const address = new Map(rows.map((r) => [String(r.L_ListingID), r.L_Address]));

  const lines = recs.map((r, i) => {
    const assessment =
      r.delta_pct === null
        ? "no recent comps to validate price"
        : `${Math.abs(r.delta_pct)}% ${r.delta_pct >= 0 ? "above" : "below"} comp value $${r.comp_price.toLocaleString("en-US")} (${r.comp_count} comps)`;

    return [
      `${i + 1}. ${address.get(r.listing_id) ?? `Listing ${r.listing_id}`}, ${r.city}`,
      `   Price: $${Number(r.price).toLocaleString("en-US")} | Similarity: ${r.similarity_score}/100`,
      `   Price check: ${assessment}`,
    ].join("\n");
  });

  const targetName = address.get(target.id) ?? `listing ${target.id}`;
  return {
    agent: "recommendationAgent",
    response: `Listings similar to ${targetName} (${target.id}):\n\n${lines.join("\n\n")}`,
    data: {
      targetId: target.id,
      targetAddress: address.get(target.id) ?? null,
      recommendations: recs.map((r) => ({ ...r, address: address.get(r.listing_id) ?? null })),
    },
  };
}

// ---------------------------------------------------------------------------
// 3b. Semantic search — Week 6 (one Gemini embedding call per question, so it is
//     off unless ALLOW_GEMINI=1). Searches the listings with cached embeddings.
// ---------------------------------------------------------------------------

export function parseTopListingIds(stdout: string): string[] {
  const line = stdout.split("\n").find((l) => l.startsWith("Top 5 listing IDs:"));
  return line ? [...line.matchAll(/'(\d+)'/g)].map((m) => m[1]) : [];
}

export async function semanticSearchAgent(text: string, userId: string): Promise<AgentResult> {
  if (!geminiAllowed()) {
    return {
      agent: "semanticSearchAgent",
      response:
        "Description search uses one Gemini embedding call per question, so it is turned off to save tokens. " +
        "Set ALLOW_GEMINI=1 to enable it, or search with filters instead (e.g. \"2 bed condos in San Diego under $1.3M\").",
    };
  }

  const stdout = await runPython(WEEK6_PYTHON, WEEK6_SCRIPT, [text]);
  const ids = parseTopListingIds(stdout);

  if (ids.length === 0) {
    return { agent: "semanticSearchAgent", response: "I couldn't find listings that match that description." };
  }

  const rows = await query<ListingRow>(
    `SELECT L_ListingID, L_Address, L_City, L_Zip, L_SystemPrice AS price, L_Keyword2 AS beds,
            LM_Dec_3 AS baths, LM_Int2_3 AS sqft, L_Type_ AS type, PhotoCount, DaysOnMarket
       FROM rets_property WHERE L_ListingID IN (${ids.map(() => "?").join(",")})`,
    ids
  );

  // Keep the similarity order from the embedding search.
  const byId = new Map(rows.map((r) => [String(r.L_ListingID), r]));
  const listings = ids.map((id) => byId.get(id)).filter((r): r is ListingRow => Boolean(r));

  // Saved so "show me similar homes" can recommend from these (they all have cached embeddings).
  updateSession(userId, { lastResults: summarizeListings(listings) });

  return {
    agent: "semanticSearchAgent",
    response: formatPropertyCards(listings),
    data: { status: "results", listings },
  };
}

// ---------------------------------------------------------------------------
// 4. RAG knowledge — Week 8 (calls Gemini, so it is off unless ALLOW_GEMINI=1)
// ---------------------------------------------------------------------------

export function geminiAllowed(): boolean {
  return process.env.ALLOW_GEMINI === "1";
}

export async function ragAgent(text: string): Promise<AgentResult> {
  if (!geminiAllowed()) {
    return {
      agent: "ragAgent",
      response:
        "The knowledge agent (Week 8 RAG) is turned off to save Gemini tokens. " +
        "Set ALLOW_GEMINI=1 to enable it for this question.",
    };
  }

  const answer = await runPython(WEEK6_PYTHON, WEEK8_SCRIPT, [text], 300_000);
  return { agent: "ragAgent", response: answer.trim() };
}

// ---------------------------------------------------------------------------
// 5. Email drafts — draft-then-approve workflow (see email_agent.ts, email_workflow.ts)
// ---------------------------------------------------------------------------

export const emailDraftAgent = makeEmailDraftAgent({
  store: new DraftStore(),
  getSession,
  detectCity: async (text) => detectCity(text, await loadKnownCities()),
  getMarketStats,
  getWeeklySales,
  getNewListings: (filters) => getNewListings(filters),
  getRecommendations: async (text, userId) => {
    const result = await recommendationAgent(text, userId);
    const data = result.data as
      | { targetId: string; targetAddress: string | null; recommendations: RecommendationSummary[] }
      | undefined;
    if (!data?.recommendations) return result.response;
    return { targetLabel: data.targetAddress ?? `listing ${data.targetId}`, recs: data.recommendations };
  },
});

export const defaultAgents: AgentRegistry = {
  propertySearchAgent,
  semanticSearchAgent,
  marketStatsAgent,
  recommendationAgent,
  ragAgent,
  emailDraftAgent,
};
