# Capstone Demo Script (5 minutes) + Backup Video Plan

Follows the handbook's "Suggested Live Demo Script": one tight, chained flow where each step
shows several capabilities. A full offline rehearsal of the same steps (real database, no
Gemini, no sending) can be generated with `scripts/demo_capstone.ts`, which writes `capstone_demo_transcript.md`
(kept out of the repository because it contains real listing data).

---

## Before the Demo (day before)

**Token note:** every WhatsApp message handled through OpenClaw costs at least one call to the
OpenClaw agent's model (Gemini). The demo has ~8 messages. Semantic search adds 1 embedding
call; the RAG question adds 1 embedding + 1 answer call. Keep OpenClaw stopped until you rehearse.

1. **Install the capstone skill.** Create `~/.openclaw/workspace/skills/real-estate-capstone/` and copy
   [`../SKILL.md`](../SKILL.md) into it. (The command in it runs the scripts from the submission folder, so no other files need copying.)
2. **Avoid competing skills.** Move the older `property-search`, `market-statistics`, `semantic-property-search`
   and `property-recommendation` folders out of `~/.openclaw/workspace/skills/` for the demo, so OpenClaw always picks the capstone skill.
3. **Settings in `~/.openclaw/.env`** (demo day only):
   ```text
   ALLOW_GEMINI=1                              # semantic search + RAG
   EMAIL_SEND_ENABLED=1                        # allow the approved email to send
   EMAIL_ALLOWED_RECIPIENTS=<your own email>   # can only email you
   ```
4. **Warm the RAG cache once** (≈261 embedding calls, one time only):
   ```bash
   cd submission/week-08-rag-pipeline
   ../week-06-embedding-vector-search/.venv/bin/python run_rag.py "What does DOM mean?"
   ```
5. **Link WhatsApp** if needed: `openclaw channels login --channel whatsapp`, then start OpenClaw.
6. **Rehearse** with a fresh session: send `reset`, then the messages below.
7. **Screen share setup:** WhatsApp (phone mirror or WhatsApp Desktop) on one side, `docs/architecture.svg` in a browser tab.

---

## The 5-Minute Flow

| Time | Send on WhatsApp | What appears | Say |
|---|---|---|---|
| 0:00–0:20 | — | Architecture diagram | "One WhatsApp chat, an orchestrator, six specialized agents, two MLS tables." |
| 0:20–1:50 | `Find me affordable homes in Pasadena and tell me whether prices are rising.` | 🔎 5 lowest-priced Pasadena listings + 📊 Pasadena market card ("Prices are **rising**, +8.0%", median $1,292,385, 36.7 days on market, list-to-close 103%) | "This is a mixed-intent question. The orchestrator classifies it with rules — no LLM call — and runs the search agent on `rets_property` and the market agent on `california_sold` in parallel, then merges them." |
| 1:50–2:50 | `make it under $700k with a pool` | Refined Pasadena listings with pools | "Same thread, new constraint: session memory keeps Pasadena and adds the budget and pool filter." *(Optional: mention the pool flag is stored as `'1'`, which you found and fixed.)* |
| 2:50–3:20 | `Modern downtown San Diego condo with city views near the water` | 🧭 Best matches (semantic search over listing descriptions) | "No filters here — a description. It's embedded with Gemini and matched by cosine similarity against listing remarks." |
| 3:20–3:50 | `Show me homes similar to the first one` | ✨ 5 similar listings, each with a ⚖️ comp-validated price check | "The recommendation engine scores 60% structured + 40% semantic similarity, then validates each price against recent sold comps." |
| 3:50–4:20 | `What's a list-to-close ratio?` | 📚 Grounded answer citing the primer / glossary | "Definitions come from indexed documents through RAG, not from the model's memory." |
| 4:20–5:00 | `Email a weekly market report for Pasadena to <your email>` → then `approve <ID>` | ✉️ Draft preview "NOT sent" → `✅ Sent "Weekly Market Report: Pasadena…"` | "Email is two steps by design: a draft, then an explicit `approve <ID>`. 'Yes' or 'send it' would be refused; secrets are blocked and sending is rate-limited." *(Show the email arriving if time allows.)* |

**If something is slow:** say what the step demonstrates while it loads. Replies take 0–2.5 s locally; most delay is the OpenClaw model call.

**Fallbacks**
- WhatsApp disconnects → share the terminal and run the same messages with
  `scripts/run_whatsapp.ts "+1 555 000 0112" "<message>" --native` (no OpenClaw needed).
- Semantic search returns nothing → `Show me homes similar to 1087995952` (has a cached embedding).
- Email doesn't arrive → show the "✅ Sent" reply and `scripts/email_cli.ts list`; mention the recipient allowlist.

---

## Backup Demo Video (5–8 minutes)

Record with macOS **Cmd + Shift + 5 → Record Selected Portion** (or QuickTime → New Screen Recording).
The handbook suggests putting diagrams, scoring internals and the guardrail tests here instead of the live slot.

1. **Architecture (1 min)** — walk through `docs/architecture.svg` top to bottom.
2. **The demo flow (2–3 min)** — the same 6 steps on WhatsApp (or the terminal fallback).
3. **Recommendation scoring (1 min)** — show `calculate_similarity_score()` in `week-07-recommendation-engine/recommendation_engine.py` and one result's comp check.
4. **Safety guardrails (1–2 min)** — run
   ```bash
   node --import <openclaw>/node_modules/tsx/dist/loader.mjs scripts/run_all_tests.ts
   ```
   and show `PASS ... Email safety guardrails (Week 11): 29/29`; then show "yes" being refused and `approve <ID>` working.
5. **Weekly report (30 s)** — open `sample_weekly_market_report.html` from Week 11 (or a fresh `email_cli.ts preview <ID>`).
6. **Schema notes (30 s)** — the `'1'` vs `"True"` flag finding in `docs/schema_annotations.md`.

**After recording:** set `ALLOW_GEMINI` and `EMAIL_SEND_ENABLED` back to off (remove them from `.env`) and stop OpenClaw.
