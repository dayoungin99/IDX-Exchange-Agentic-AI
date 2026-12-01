# Week 8 — Real Estate RAG Pipeline

## Deliverable

**RAG skill that answers "What does DOM mean?", "What columns are in california_sold?", and "What is a list-to-close ratio?" using indexed source documents.**

## 1. Overview

This project implements a Retrieval-Augmented Generation (RAG) pipeline that answers real estate terminology, MLS field definition, and market statistics questions from reference documents, instead of relying on the model's own knowledge.

## 2. Knowledge Sources

| File | Content |
|---|---|
| `real_estate_primer.txt` | Real Estate Data Analyst Primer: terminology and market metrics |
| `trestle_metadata.txt` | Trestle Property Metadata: RESO-standard MLS field definitions |
| `california_sold_schema.txt` | The 46 actual columns of the `california_sold` MySQL table |
| `san_diego_market_summary.txt` | San Diego market summary from the Week 5 market statistics agent |
| `glossary_aliases.txt` | Alternate names for key terms (the primer calls the list-to-close ratio the "sale-to-list ratio") |

Only the `.txt` files are indexed.

> **Not included in this repository:** the course documents (`real_estate_primer.txt`, `trestle_metadata.txt`
> and their original PDFs) are internship materials, so they are not published here. To run the pipeline,
> place the text versions of the Real Estate Data Analyst Primer and the Trestle Property Metadata in
> `knowledge/` with those file names. The other three files are my own and are included.

## 3. Pipeline Architecture

1. Load the `.txt` documents from `knowledge/`.
2. Split them into 600-character chunks with 100-character overlap (261 chunks).
3. Embed each chunk with `gemini-embedding-001`.
4. Cache embeddings in `embedding_cache.json` (loaded once, saved every 25 new embeddings), so each chunk is only embedded once.
5. Embed the question and retrieve the top 4 chunks by cosine similarity.
6. Generate an answer with `gemini-2.5-flash` using only the retrieved context.
7. Include the source document names in the answer.

## 4. Files

| File | Purpose |
|---|---|
| `rag_pipeline.py` | `chunk_text`, `load_documents`, `index_documents`, `cached_embedding`, `cosine_similarity`, `retrieve`, `build_prompt`, `rag_answer`, Gemini helpers |
| `run_rag.py` | Command-line entry point used by the OpenClaw skill |
| `test_rag_pipeline.py` | Offline tests with mock embeddings (no API calls) |
| `SKILL.md` | OpenClaw skill definition (`rag-real-estate`) |

## 5. Running

```bash
../week-06-embedding-vector-search/.venv/bin/python run_rag.py "What does DOM mean?"
```

- Paths are resolved relative to `rag_pipeline.py`, so the script works from any directory.
- `GEMINI_API_KEY` is read from the environment or `~/.openclaw/.env`.
- API usage: the first run makes about 261 embedding calls (one per chunk); after that, each question costs 2 calls (one embedding + one answer).

## 6. Testing

```bash
python3 test_rag_pipeline.py
```

Result: **8/8 tests passed** (no API key needed):

- Chunking and overlap, invalid overlap rejected
- Cosine similarity
- All knowledge files load
- Embedding cache reuse (second run makes zero embedding calls)
- Retrieval for the three handbook questions returns chunks containing the answer terms
- Prompt includes sources and question; `rag_answer` passes the prompt to the generator

The retrieval test uses a word-overlap mock embedding, so it checks the pipeline and the knowledge content, not Gemini's semantic ranking.

## 7. Current Status

The pipeline is implemented and passes offline tests. The live Gemini run of the three handbook questions, and the OpenClaw/WhatsApp integration, are still to be verified.

## 8. Limitations

- Only one city (San Diego) has a market summary in the knowledge base.
- `rets_property` legacy field names (`L_SystemPrice`, `L_Keyword2`, etc.) are not indexed; the handbook lists the schema table on pages 4–5 as an optional extra source.
- The index is rebuilt in memory on every run (fast once the cache is filled).
