---
name: real-estate-orchestrator
description: Single entry point for all real estate questions. Routes each message to the property search, market statistics, recommendation, knowledge (RAG), or email draft agent, and splits mixed questions across agents in parallel.
---

# Real Estate Orchestrator

Use this skill for every real estate message from the user: property searches, market questions,
requests for similar listings, definitions of real estate terms, and email drafts.
It replaces calling the individual property-search, market-statistics, and property-recommendation skills.

## Agents

| Intent | Agent | Source |
|---|---|---|
| search | propertySearchAgent | Weeks 2–4, `rets_property` (multi-turn) |
| market | marketStatsAgent | Week 5, `california_sold` |
| recommend | recommendationAgent | Week 7, cached Week 6 embeddings + sold comps |
| knowledge | ragAgent | Week 8 RAG (off unless `ALLOW_GEMINI=1`) |
| email | emailDraftAgent | Drafts only — never sends |
| mixed | search + market in parallel | e.g. "Find homes in Pasadena and tell me if prices are rising" |

## Execution

Run the orchestrator with a consistent user ID and the user's latest message:

```bash
node --env-file="$HOME/.openclaw/.env" \
--import "$HOME/Desktop/26Fall/IDXExchange-Internship/ai-agentic-engineer/openclaw/node_modules/tsx/dist/loader.mjs" \
{baseDir}/scripts/run_orchestrator.ts "<userId>" '<userMessage>'
```

- Use the same user ID across messages so search filters and last results are remembered.
- Pass short replies ("1.2 million", "3", "any") through unchanged; they answer the agent's last question.
- Return the command's stdout to the user as-is. The `[intent: ...]` line on stderr is for debugging only.

## Rules

- Do not answer real estate data questions from your own knowledge; use the script output.
- Do not set `ALLOW_GEMINI=1` unless the user explicitly asks for a knowledge (RAG) answer.
- Email drafts are never sent. Show the draft and say it is pending approval.
