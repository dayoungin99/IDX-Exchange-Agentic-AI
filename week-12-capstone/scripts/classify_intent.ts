// Rule-based intent classifier. It uses keyword patterns only (no LLM call),
// so routing is fast, free, and predictable.

export type Intent = "search" | "semantic" | "market" | "recommend" | "knowledge" | "email" | "mixed" | "unknown";

export interface Classification {
  intent: Intent;
  // The agents a "mixed" query is split across (one entry for single intents).
  parts: Exclude<Intent, "mixed" | "unknown">[];
}

// Definitional questions: "What does DOM mean?", "What is a list-to-close ratio?", "What columns are in california_sold?"
const KNOWLEDGE =
  /\b(what does .+ (mean|stand for)|what(?:'s| is) (a|an)\b|what are (the )?(columns|fields)|what columns|which columns|define\b|definition|meaning of|stand for|explain (the term|what))/i;

const EMAIL = /\b(e-?mail|draft (a|an|the)?\s*(report|summary|message|alert)|send (me|them|him|her|a|an|the)|(listing )?alerts?)\b/i;

const RECOMMEND = /\b(similar|like (this|that|it)|more like|comparable|recommend\w*|alternatives?)\b/i;

// Descriptive, "feel"-based requests go to embedding search (Week 6) instead of SQL filters.
const SEMANTIC =
  /\b(charming|cozy|craftsman|character|spanish|mediterranean|mid-century|contemporary|rustic|luxur(y|ious)|quiet|peaceful|vibe|feels?|style|bright|airy|open[- ]concept|remodeled|renovated|historic|penthouse|loft|walkable|(ocean|mountain|city|water|canyon) views?|near the (beach|water|ocean|park)|something like)\b/i;

const MARKET =
  /\b(market|median|average|avg|price per (sq|square)|trends?|prices are|prices (rising|falling|going)|rising|falling|going (up|down)|apprecia\w*|good time to (buy|sell)|inventory|list-to-close|sold for)\b/i;

const SEARCH_NOUN =
  /\b(homes?|houses?|condos?|condominiums?|townhomes?|townhouses?|listings?|properties|single[\s-]family|apartments?|land)\b/i;
const SEARCH_VERB = /\b(find|show|search|looking for|list|get me|any)\b/i;
// Filters that only make sense for a listing search.
export const SEARCH_FILTER =
  /(\d+\s*[-\s]?(bed|bd|bedroom|bath|ba|bathroom)s?\b|\bunder\s+\$?\d|\$\s?\d[\d,.]*\s*(k|m)?\b|\b(sq ?ft|square feet)\b|\bwith a (pool|view)\b)/i;

export function classifyIntent(query: string): Classification {
  const q = query.trim();

  if (KNOWLEDGE.test(q)) return { intent: "knowledge", parts: ["knowledge"] };
  if (EMAIL.test(q)) return { intent: "email", parts: ["email"] };
  if (RECOMMEND.test(q)) return { intent: "recommend", parts: ["recommend"] };

  // Descriptions without hard filters ("charming craftsman with mountain views") -> semantic search.
  // With hard filters ("modern 3 bed condo under $1M") the structured search is more precise.
  if (SEMANTIC.test(q) && !SEARCH_FILTER.test(q) && !MARKET.test(q)) {
    return { intent: "semantic", parts: ["semantic"] };
  }

  const hasNoun = SEARCH_NOUN.test(q);
  const isSearch = hasNoun && (SEARCH_VERB.test(q) || SEARCH_FILTER.test(q));
  const isMarket = MARKET.test(q);

  if (isSearch && isMarket) return { intent: "mixed", parts: ["search", "market"] };
  if (isMarket) return { intent: "market", parts: ["market"] };
  if (isSearch || hasNoun) return { intent: "search", parts: ["search"] };

  return { intent: "unknown", parts: [] };
}
