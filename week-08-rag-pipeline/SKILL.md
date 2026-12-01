---
name: rag-real-estate
description: Answer real estate terminology, MLS field definitions, and market statistics questions using retrieved information from local reference documents.
---

# Real Estate RAG Skill

Use this skill when a user asks about:

- Real estate terminology, such as Days on Market (DOM) or the list-to-close ratio.
- MLS fields and the `california_sold` database schema.
- Definitions from the Real Estate Data Analyst Primer or the Trestle metadata.
- The San Diego market summary produced by the Week 5 market statistics agent.

## Knowledge Sources

All files are in `{baseDir}/knowledge/`:

1. `real_estate_primer.txt` — Real estate concepts and terminology (Real Estate Data Analyst Primer).
2. `trestle_metadata.txt` — RESO-standard MLS field definitions (Trestle metadata).
3. `california_sold_schema.txt` — The 46 columns of the `california_sold` table.
4. `san_diego_market_summary.txt` — Week 5 market summary for San Diego.
5. `glossary_aliases.txt` — Alternate names for key terms (list-to-close = sale-to-list ratio, DOM).

## Execution

Run the entry point with the user's question:

```bash
~/Desktop/26Fall/IDXExchange-Internship/ai-agentic-engineer/submission/week-06-embedding-vector-search/.venv/bin/python \
  {baseDir}/run_rag.py "<user question>"
```

- The script finds its knowledge files and embedding cache relative to its own location, so it can run from any directory.
- It reads `GEMINI_API_KEY` from the environment or `~/.openclaw/.env`.
- The first run embeds every knowledge chunk once (about 260 embedding calls) and saves them to `embedding_cache.json`. Later runs make only 2 API calls per question (one embedding, one answer).
- Return the script's output to the user.

## Answering Rules

- Answer using only the retrieved document context.
- Do not invent MLS fields, definitions, or market statistics.
- If the documents do not contain enough information, say so clearly.
- Cite the source document names.
- For questions about the exact `california_sold` columns, rely on `california_sold_schema.txt`.

## Status

The pipeline passes offline tests (`test_rag_pipeline.py`, mock embeddings, no API calls).
Live Gemini runs are pending: only run `run_rag.py` when the user explicitly asks a question for this skill, never on a schedule or automatically.
