# Week 10 — WhatsApp Communication Layer

## Deliverable

**End-to-end WhatsApp assistant handling property search, market questions, and recommendations with clean formatted responses.**

## 1. Overview

This week puts the Week 9 orchestrator behind a WhatsApp interface. Each incoming WhatsApp
message goes through a handler that identifies the sender, routes the message to the right
agents, and turns the results into short, phone-friendly replies.

```text
WhatsApp → OpenClaw WhatsApp channel → run_whatsapp.ts
        → onWhatsAppMessage()  (sender ID, help/reset, media check)
        → orchestrate()        (Week 9: classify intent, call agents)
        → [agents] → rets_property / california_sold
        → formatForWhatsApp()  (cards, sections, length limit)
        → OpenClaw converts Markdown to WhatsApp formatting → WhatsApp
```

## 2. Features

| Feature | How |
|---|---|
| Per-person memory | Each sender number becomes its own session ID (`+1 555 123 4567` → `whatsapp:15551234567`), so filters are remembered per person. |
| Listing cards | 🏠 address, 💰 price, beds/baths, sq ft, 📸 photo count, 📅 days on market. At most 5 cards, plus "…and N more". |
| Market replies | 📊 median price, average price and $/sq ft, days on market, list-to-close ratio, sold vs. active, and 📈/📉/➡️ price trend. |
| Recommendations | ✨ 5 similar listings with a match score and a ⚖️ comp-validated price check. |
| Mixed questions | Listings and market in one message, separated by a divider. |
| Help and reset | "hi", "help" or "menu" shows the menu; "reset" or "start over" clears the sender's search. |
| Media | Images, voice notes, etc. get "I can only read text messages for now." |
| Safety | Errors become "Sorry, I hit an issue. Please try again." (no error details or credentials). Input is capped at 1,000 characters, replies at 3,500 (WhatsApp's limit is 4,096; OpenClaw splits at 4,000). |
| Formatting | Output is Markdown (`**bold**`) because OpenClaw's WhatsApp channel converts the agent's Markdown reply to WhatsApp formatting (`*bold*`). `--native` prints WhatsApp syntax directly for previews. |

## 3. Files

| File | Purpose |
|---|---|
| `scripts/run_whatsapp.ts` | CLI entry point for the OpenClaw skill: `<sender number> "<message>" [--native]` |
| `scripts/whatsapp_handler.ts` | `onWhatsAppMessage()`: sender ID, help/reset/media handling, typing hook, error handling |
| `scripts/format_whatsapp.ts` | `formatForWhatsApp()`: listing, market and recommendation cards, mixed sections, length limit |
| `scripts/simulate_whatsapp.ts` | Runs a scripted conversation against the real database and saves a transcript |
| `scripts/test_whatsapp.ts` | Test suite (fake orchestrator results; no database, API or WhatsApp) |
| Week 9 copies | `orchestrator.ts`, `classify_intent.ts`, `agents.ts`, and the Week 4 search scripts |

The only Week 9 change: `recommendationAgent` now also returns street addresses in its data, so the WhatsApp cards can show them.

## 4. Running

```bash
node --env-file="$HOME/.openclaw/.env" \
  --import "<openclaw>/node_modules/tsx/dist/loader.mjs" \
  scripts/run_whatsapp.ts "+15551234567" "Find homes in Irvine"
```

Add `--native` to see WhatsApp's own formatting. To connect real WhatsApp, install this folder as an OpenClaw skill (see `SKILL.md`) with the WhatsApp channel linked (`openclaw channels login --channel whatsapp`).

## 5. Testing

### Test suite

```bash
node --import "<openclaw>/node_modules/tsx/dist/loader.mjs" scripts/test_whatsapp.ts
```

Result: **18/18 tests passed**.

- **Handler:** stable user IDs from numbers and WhatsApp IDs, typing indicator before routing, friendly errors with no leaked details, help/greeting menu, per-sender reset, media notice, long-message trimming.
- **Formatting:** listing card fields, Markdown vs. WhatsApp bold, 5-card cap with "…and N more", follow-up questions unchanged, empty results, market card with trend icon, recommendation price checks, mixed sections in order, pass-through for RAG/help, 3,500-character limit.

### Simulated conversation (real database)

`scripts/simulate_whatsapp.ts` sends 10 messages through the real handler, orchestrator, agents and MySQL database and writes the full replies to `whatsapp_demo_transcript.md` (not included in the repository because it contains real listing data; run the script to regenerate it).

| Message | Reply |
|---|---|
| Hi | Help menu |
| Find homes in Irvine → Under $1.2M → Single family with at least 3 beds | Follow-up questions, then 4 Irvine listing cards |
| Is now a good time to buy in San Diego? | San Diego market card, prices roughly flat |
| Find me affordable homes in Pasadena and tell me whether prices are rising. | 5 listing cards + Pasadena market card, prices rising |
| Show me listings similar to 1118422731 | 5 similar listings with price checks |
| What does DOM mean? | RAG turned off to save Gemini tokens |
| (image) | Text-only notice |
| reset | Starting fresh |

Each reply took 0–2.3 seconds.

## 6. Current Status

The WhatsApp layer is complete and tested with simulated messages against the real database.
The live test through a linked WhatsApp account is postponed until after Week 11, because
every message handled by OpenClaw also uses the OpenClaw agent's model (Gemini) tokens.

## 7. Limitations

- Each WhatsApp message costs at least one model call by the OpenClaw agent to run the skill.
- Recommendations only work for the 80 listings with cached Week 6 embeddings.
- The RAG agent stays off until live Gemini testing.
- Text messages only; images and voice notes are not processed.
