import { classifyIntent, SEARCH_FILTER } from "./classify_intent";
import type { Intent } from "./classify_intent";
import type { UserSession } from "./session";

export interface AgentResult {
  agent: string;
  response: string;
  data?: unknown;
}

export interface AgentContext {
  // The overall intent; agents behave slightly differently inside a mixed query
  // (e.g. the search agent returns listings right away instead of asking follow-ups).
  intent: Intent;
}

export type AgentFn = (query: string, userId: string, ctx: AgentContext) => Promise<AgentResult>;

export interface AgentRegistry {
  propertySearchAgent: AgentFn;
  semanticSearchAgent: AgentFn;
  marketStatsAgent: AgentFn;
  recommendationAgent: AgentFn;
  ragAgent: AgentFn;
  emailDraftAgent: AgentFn;
}

export interface OrchestratorDeps {
  agents: AgentRegistry;
  getSession: (userId: string) => UserSession;
}

export interface OrchestratorResult {
  intent: Intent;
  agents: string[];
  response: string;
  results: AgentResult[];
}

const HELP_MESSAGE =
  "I'm not sure how to help with that. Try asking about properties " +
  '(e.g. "Find 3-bedroom condos in Irvine under $1.2M"), market trends ' +
  '("Is now a good time to buy in San Diego?"), similar listings, or real estate terms ("What does DOM mean?").';

const AGENT_FOR: Record<string, keyof AgentRegistry> = {
  search: "propertySearchAgent",
  semantic: "semanticSearchAgent",
  market: "marketStatsAgent",
  recommend: "recommendationAgent",
  knowledge: "ragAgent",
  email: "emailDraftAgent",
};

const GREETING = /^\s*(hi|hello|hey|thanks|thank you|ok|okay|bye)\b/i;
const NO_PREFERENCE = /\b(any|anything|no preference|doesn'?t matter|no limit|whatever|either|skip)\b/i;
const TYPE_WORD = /\b(condo|town\s?(home|house)|single[\s-]?family|house|home|land)/i;

// Does this reply look like an answer to the follow-up question the search agent asked?
function answersFollowUp(query: string, lastAsked: NonNullable<UserSession["lastAsked"]>): boolean {
  if (NO_PREFERENCE.test(query)) return lastAsked !== "city";

  switch (lastAsked) {
    case "maxPrice":
    case "beds":
      return /\d/.test(query);
    case "type":
      return TYPE_WORD.test(query);
    case "city":
      // A short name such as "Irvine" or "Newport Beach".
      return /^[A-Za-z][A-Za-z\s'-]*$/.test(query.trim().replace(/[.!?]+$/, "")) && query.trim().split(/\s+/).length <= 4;
  }
}

// A short reply ("Under $1.2M", "3", "any") continues an in-progress property search.
function continuesSearch(query: string, session: UserSession): boolean {
  if (GREETING.test(query)) return false;
  if (session.lastAsked) return answersFollowUp(query, session.lastAsked);
  return Boolean(session.city) && SEARCH_FILTER.test(query);
}

async function runAgent(
  agents: AgentRegistry,
  name: keyof AgentRegistry,
  query: string,
  userId: string,
  ctx: AgentContext
): Promise<AgentResult> {
  try {
    return await agents[name](query, userId, ctx);
  } catch (error) {
    // One failing agent must not break the whole reply (important for mixed queries).
    const reason = error instanceof Error ? error.message : String(error);
    return { agent: name, response: `Sorry, the ${name} hit an error: ${reason}` };
  }
}

export function formatCombinedResponse(results: AgentResult[]): string {
  if (results.length === 1) return results[0].response;

  const titles: Record<string, string> = {
    propertySearchAgent: "Listings",
    semanticSearchAgent: "Best Matches",
    marketStatsAgent: "Market Trends",
    recommendationAgent: "Similar Listings",
    ragAgent: "Knowledge",
    emailDraftAgent: "Email Draft",
  };

  return results
    .map((r) => `=== ${titles[r.agent] ?? r.agent} ===\n${r.response}`)
    .join("\n\n");
}

export async function orchestrate(
  query: string,
  userId: string,
  deps: OrchestratorDeps
): Promise<OrchestratorResult> {
  let { intent, parts } = classifyIntent(query);

  if (intent === "unknown" && continuesSearch(query, deps.getSession(userId))) {
    intent = "search";
    parts = ["search"];
  }

  if (parts.length === 0) {
    return { intent, agents: [], response: HELP_MESSAGE, results: [] };
  }

  const agentNames = parts.map((p) => AGENT_FOR[p]);

  // Mixed queries run their agents in parallel, then merge the answers.
  const results = await Promise.all(
    agentNames.map((name) => runAgent(deps.agents, name, query, userId, { intent }))
  );

  return {
    intent,
    agents: agentNames,
    response: formatCombinedResponse(results),
    results,
  };
}
