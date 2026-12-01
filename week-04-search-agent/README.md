# Week 4 — Conversational Property Search Agent

## Deliverable

**Multi-turn WhatsApp conversation that progressively refines a search query and returns `rets_property` results with address, price, beds/baths, and photo count.**

## 1. Overview

This week turns the single-turn search from Week 3 into a multi-turn conversation.
The agent remembers each user's filters across messages, asks follow-up questions
for missing information, and runs the search once it has enough detail.

## 2. Example Conversation

```text
User:  Find homes in Irvine
Agent: What is your budget?
User:  1.2 million
Agent: Any preferences — condo, townhome, or single family?
User:  single family
Agent: How many bedrooms do you need?
User:  3
Agent: Property 1
       Address: 7 Wilking Dr., Irvine, 92620
       Price: $1,128,888
       Beds: 3
       Baths: 3.0
       Square Feet: 1672
       Photos: 28
       Type: SingleFamilyResidence
       Status: Active
       ...
```

## 3. How It Works

| Step | File | What it does |
|---|---|---|
| 1 | `run_conversation.ts` | CLI entry point: `<userId> "<message>"`. Closes the MySQL pool when done so the process exits. |
| 2 | `refine_query.ts` | Parses the message and merges new filters into the user's session. |
| 3 | `follow_up.ts` | Finds the next missing filter (city → budget → type → bedrooms) and asks for it. |
| 4 | `active_listings.ts` | Runs a parameterized query on `rets_property` (`L_Status = 'Active'`). |
| 5 | `format_property_cards.ts` | Formats address, price, beds, baths, sq ft, photo count, type and status. |

`session.ts` stores each user's session in `sessions.json`, so memory persists across separate CLI calls from OpenClaw.

## 4. Conversation Handling

- **Full sentences:** "Single family with at least 3 beds" fills several filters at once.
- **Short answers:** replies like "1.2 million", "$900,000", "condo", "3" or "2+" are read as answers to the question the agent just asked.
- **No preference:** "any", "no preference" or "doesn't matter" skips that filter (except city, which is required).
- **Refinement:** "make it under $1M" updates the budget and keeps the other filters.
- **New search:** mentioning a different city, or saying "start over" / "new search", clears the old filters.

## 5. Running

```bash
node --env-file="$HOME/.openclaw/.env" \
  --import "<openclaw>/node_modules/tsx/dist/loader.mjs" \
  scripts/run_conversation.ts "user123" "Find homes in Irvine"
```

Use the same user ID across messages to keep the conversation.

## 6. Testing

- `scripts/test_parse_property_query.ts`: 10/10 parser tests pass.
- Multi-turn conversations tested from the command line against the local MySQL database: the handbook flow, short answers, "any" answers, a missing city, switching cities, and "start over".

## 7. Limitations

- Rule-based parsing (regex), so unusual phrasings may not be understood.
- Returns the first 10 matches sorted by price (no "next page" command yet).
- WhatsApp delivery is tested in the WhatsApp week; this week was tested through the CLI and OpenClaw.
