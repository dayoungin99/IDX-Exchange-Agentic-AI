# Week 12 — Capstone: IDX Multi-Agent Real Estate Assistant

## Deliverable

**A single, production-ready multi-agent AI assistant integrating every component from the program — fully operational, documented, and demo-ready.**

![Architecture](docs/architecture.svg)

## 1. Deliverables Checklist

| Handbook item | Where | Status |
|---|---|---|
| GitHub repository with clean commit history and README | Repository root `README.md` + one README per week | ✅ |
| Architecture diagram (full multi-agent flow with both databases) | [`docs/architecture.svg`](docs/architecture.svg) | ✅ |
| Schema annotation document — field-usage notes | [`docs/schema_annotations.md`](docs/schema_annotations.md) | ✅ |
| 5-minute live demo via WhatsApp + screen share | Script: [`docs/demo_script.md`](docs/demo_script.md) · offline rehearsal: `scripts/demo_capstone.ts` | 🗓️ live session |
| Demo video recording (backup) | Recording plan in [`docs/demo_script.md`](docs/demo_script.md#backup-demo-video-58-minutes) | 🗓️ to record |
| Written reflection: what worked, what you would change | [`docs/reflection.md`](docs/reflection.md) | ✏️ draft to personalize |

## 2. Required Features

| Feature | Source database(s) | Implementation |
|---|---|---|
| Natural language property search | `rets_property` | Week 2 parser → Week 3 parameterized SQL (`parse_property_query.ts`, `active_listings.ts`) |
| Conversational multi-turn memory | `rets_property` | Week 4 sessions + follow-ups (`session.ts`, `refine_query.ts`, `follow_up.ts`) |
| Market analytics & trends | `california_sold` | Week 5 scripts via `marketStatsAgent` |
| Comp-validated price assessments | `california_sold` | Week 7 `validate_with_comps` via `recommendationAgent` |
| Semantic similarity search | `rets_property` (`L_Remarks` embeddings) | Week 6 script via **`semanticSearchAgent` (new this week)** |
| Recommendation engine | `rets_property` + `california_sold` | Week 7 hybrid score (60% structured / 40% semantic) |
| RAG knowledge assistant | Indexed docs + MLS field definitions | Week 8 pipeline via `ragAgent` |
| Multi-agent orchestration | Both tables | Week 9 `orchestrate()` + `classifyIntent()` |
| WhatsApp communication layer | Both tables | Week 10 `onWhatsAppMessage()` + `formatForWhatsApp()` |
| Email drafting with approval gate | Both tables | Week 11 draft → `approve <ID>` → guardrails → Gmail |

## 3. What Changed This Week

- **Semantic search agent:** descriptions without hard filters ("charming craftsman with mountain views",
  "modern downtown condo with city views") now route to the Week 6 embedding search. Its results are saved,
  so "show me homes similar to the first one" chains straight into the recommendation engine — the
  handbook's "semantic search + recommendation" demo step. Like RAG, it calls Gemini only with `ALLOW_GEMINI=1`.
- **Pool / view filter fix:** the MLS data stores yes/no flags as `'1'`, `''` or NULL, never `"True"`, so
  "with a pool" searches in Weeks 3–11 always returned 0 rows. The capstone matches `IN ('1','True')`
  (verified: 0 → 7,038 matching listings).
- **"What's a …?" routing fix:** contractions like the handbook's "What's a list-to-close ratio?" now go to
  the RAG agent instead of the market agent.
- **Portable paths:** `IDX_SUBMISSION_DIR` can point the agents to the week folders when the scripts run from elsewhere.
- **One test command** for all suites: `scripts/run_all_tests.ts`.
- **Demo rehearsal:** `scripts/demo_capstone.ts` runs the handbook's 5-minute script end to end.

## 4. Running

```bash
# Ask the assistant anything (same entry point OpenClaw uses)
node --env-file="$HOME/.openclaw/.env" --import "<openclaw>/node_modules/tsx/dist/loader.mjs" \
  scripts/run_whatsapp.ts "+15551234567" "Find me affordable homes in Pasadena and tell me whether prices are rising."

# Rehearse the 5-minute demo (real database; no Gemini unless ALLOW_GEMINI=1; email always dry run)
node --env-file="$HOME/.openclaw/.env" --import "<openclaw>/node_modules/tsx/dist/loader.mjs" scripts/demo_capstone.ts

# Run every test suite (no database, Gemini or email)
node --import "<openclaw>/node_modules/tsx/dist/loader.mjs" scripts/run_all_tests.ts
```

Requires the Week 5 and Week 6 Python virtual environments, the Week 6 `embedding_cache.json`, and the
Week 7 and Week 8 folders next to this one (or `IDX_SUBMISSION_DIR` pointing to them).
To use it through WhatsApp, follow the setup in [`docs/demo_script.md`](docs/demo_script.md).

| Setting | Default | Effect |
|---|---|---|
| `ALLOW_GEMINI=1` | off | Enables semantic search and RAG (Gemini calls) |
| `EMAIL_SEND_ENABLED=1` | off | Approved drafts are actually sent (otherwise dry run) |
| `EMAIL_ALLOWED_RECIPIENTS` | none | Optional allowlist, e.g. your own address for the demo |

## 5. Testing

```text
PASS  Orchestrator routing & mixed intents (Weeks 6-9): 50/50
PASS  WhatsApp handler & formatting (Week 10): 18/18
PASS  Email safety guardrails (Week 11): 29/29
All suites passed  (97 tests)
```

New this week: semantic routing (descriptions vs. hard filters), the semantic agent's Gemini guard,
parsing of the Week 6 output, and "What's a …?" routing.

### Demo rehearsal (real database, Gemini off, email dry run)

`scripts/demo_capstone.ts` writes the full replies to `capstone_demo_transcript.md` (not included in the repository because it contains real listing data; run the script to regenerate it):

| Step | Message | Result |
|---|---|---|
| 1. Mixed intent | Find me affordable homes in Pasadena and tell me whether prices are rising. | 5 listings + Pasadena market card, prices rising (+8.0%) |
| 2. Multi-turn | make it under $700k with a pool | Pasadena listings under $700k with pools (first page of 10; 5 shown as cards) |
| 3. Semantic + recommendation | Modern downtown San Diego condo with city views near the water → similar homes | Semantic search off (no Gemini); similar-listing step returned 5 San Diego matches with comp checks |
| 4. RAG | What's a list-to-close ratio? | Routed to RAG (off without Gemini) |
| 5. Email | Email a weekly market report for Pasadena → approve &lt;ID&gt; | Draft with 9 sales this week + 12-month summary; approved as a dry run |

## 6. Known Limitations

- Semantic search and recommendations cover the 80 listings with cached embeddings.
- Keyword routing can misread unusual phrasings.
- The data is a snapshot (sales through September 2026), so year-over-year trends are unavailable.
- Live WhatsApp, Gemini (semantic + RAG) and a real email send happen on demo day, following `docs/demo_script.md`.
