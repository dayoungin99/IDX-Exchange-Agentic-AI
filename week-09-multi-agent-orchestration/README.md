# Week 9 — Multi-Agent Orchestration

## Deliverable

**A single OpenClaw entry point that correctly routes queries across all five agents, with a test suite demonstrating mixed-intent handling.**

## 1. Overview

This week combines the agents from Weeks 2–8 behind one coordinator. The orchestrator
classifies each incoming message, sends it to the right agent, and for mixed questions
runs several agents in parallel and merges their answers into one reply.

```text
User message
    │
    ▼
run_orchestrator.ts  ──►  classifyIntent()  (keyword rules, no LLM call)
                                │
     ┌──────────────┬───────────┼──────────────┬───────────────┐
     ▼              ▼           ▼              ▼               ▼
 search         market      recommend      knowledge         email
     │              │           │              │               │
propertySearch  marketStats  recommendation   rag          emailDraft
  Agent           Agent        Agent         Agent           Agent
(Weeks 2–4)     (Week 5)     (Week 7)       (Week 8)      (draft only)
rets_property  california_  rets_property  knowledge/     california_sold
               sold +       + sold comps   documents      or last results
               rets_property
     │              │           │              │               │
     └──────────────┴───────────┴──────┬───────┴───────────────┘
                                       ▼
                          formatCombinedResponse()  ──►  reply
```

"mixed" = search + market run **in parallel** (`Promise.all`), shown as `=== Listings ===` and `=== Market Trends ===`.

## 2. Agent Registry

| Agent | Handles | Implementation |
|---|---|---|
| `propertySearchAgent` | "Find 3-bed condos in Irvine under $1.2M" | Week 4 multi-turn search (TypeScript). Inside a mixed query it returns the 5 lowest-priced matches right away instead of asking follow-ups. |
| `marketStatsAgent` | "Is now a good time to buy in San Diego?" | Runs the Week 5 Python script; formats median price, DOM, list-to-close ratio, sales vs. inventory, and the price trend. |
| `recommendationAgent` | "Show me listings similar to 1118422731" | Runs the Week 7 Python script (cached Week 6 embeddings, no API calls) and adds street addresses. Uses a listing ID from the message or the user's last search results. |
| `ragAgent` | "What does DOM mean?" | Runs the Week 8 RAG script. **Off by default** to save Gemini tokens; enabled only with `ALLOW_GEMINI=1`. |
| `emailDraftAgent` | "Email a market report for Irvine to client@example.com" | Builds a draft (market report or summary of last results) with status `pending_approval`. **Never sends** — sending with approval comes in Week 11. |

## 3. Intent Routing

`classifyIntent()` in `scripts/classify_intent.ts` uses keyword rules, checked in this order:

1. **knowledge** — definitional questions: "what does … mean", "what is a/an …", "what columns", "define".
2. **email** — "email", "draft a report/summary", "send me …".
3. **recommend** — "similar", "like this", "comparable", "recommend", "alternatives".
4. **search / market / mixed** — a property noun plus a search verb or filter means search; market words ("median", "average", "trend", "prices rising", "good time to buy") mean market; both means **mixed**.
5. **Conversation continuation** — if the property search is waiting for an answer, a reply that fits the question ("1.2 million", "3", "condo", "any", a city name) goes back to the search agent. After results, a refinement like "make it under $1M" re-runs the search.
6. Otherwise **unknown**: a help message, no agent is called.

Cities are matched against every city name in `california_sold` and `rets_property`, so "Find homes in Pasadena and tell me whether prices are rising" correctly extracts "Pasadena".

If one agent fails, the orchestrator still returns the others' answers with a short error note.

## 4. Files

| File | Purpose |
|---|---|
| `scripts/run_orchestrator.ts` | CLI entry point used by the OpenClaw skill |
| `scripts/orchestrator.ts` | `orchestrate()`, continuation rules, `formatCombinedResponse()` |
| `scripts/classify_intent.ts` | Rule-based intent classifier |
| `scripts/agents.ts` | The five agents |
| `scripts/city_detection.ts` | City lookup from the database |
| `scripts/format_market_summary.ts` | Formats Week 5 output, price trend direction |
| `scripts/python_runner.ts` | Runs the Week 5/7/8 Python scripts |
| `scripts/test_orchestrator.ts` | Test suite (mock agents, no database or API) |
| Week 4 copies | `parse_property_query.ts`, `refine_query.ts`, `follow_up.ts`, `session.ts`, `conversational_search.ts`, `active_listings.ts`, `format_property_cards.ts`, `db.ts` |

## 5. Running

```bash
node --env-file="$HOME/.openclaw/.env" \
  --import "<openclaw>/node_modules/tsx/dist/loader.mjs" \
  scripts/run_orchestrator.ts "user123" "Find me affordable homes in Pasadena and tell me whether prices are rising."
```

Requires the Week 5 and Week 6 Python virtual environments (`.venv`) and the Week 6 `embedding_cache.json`.

## 6. Testing

```bash
node --import "<openclaw>/node_modules/tsx/dist/loader.mjs" scripts/test_orchestrator.ts
```

Result: **43/43 tests passed** — no database, Python, or API key needed.

- **Intent classification:** 21 queries across all six intents, including the handbook's mixed example and the three Week 8 RAG questions.
- **Routing:** each single intent calls exactly one correct agent with the original query.
- **Mixed intent:** search and market agents run in parallel (both start before either finishes), both are told the intent is mixed, and the reply has both sections in order.
- **Error isolation:** one failing agent in a mixed query does not hide the other's answer.
- **Multi-turn:** short answers to each follow-up question go back to search; greetings and unrelated messages do not.
- **Helpers:** city detection, market summary formatting, trend direction, NaN-safe JSON parsing.
- **Safety:** the RAG agent makes no Gemini call unless `ALLOW_GEMINI=1`; email drafts are always `pending_approval`.

### Live run (local MySQL, RAG off)

| Message | Routed to | Result |
|---|---|---|
| Find me affordable homes in Pasadena and tell me whether prices are rising. | search + market | 5 lowest-priced Pasadena listings + Pasadena market summary |
| make it under $1M | search | Refined Pasadena listings |
| Show me listings similar to 1118422731 | recommend | 5 similar listings with comp-validated price checks |
| Is now a good time to buy in San Diego? | market | Median $950,000, 27.6 DOM, 99.5% list-to-close, trend roughly flat |
| What does DOM mean? | knowledge | "Turned off to save Gemini tokens" message |
| Email a market report for Irvine to client@example.com | email | Draft with Irvine market report, status pending_approval, not sent |
| Hello | unknown | Help message |

## 7. Limitations

- Keyword routing can misread unusual phrasings; an LLM classifier could be added later at a token cost.
- Recommendations only work for the 80 listings with cached Week 6 embeddings.
- The RAG agent stays off until live Gemini testing (planned after Week 11).
- WhatsApp delivery is added in Week 10; email sending with approval in Week 11.
