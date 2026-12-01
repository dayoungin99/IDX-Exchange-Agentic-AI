# Multi-Agent AI Real Estate Assistant

A production-oriented multi-agent AI system for natural-language
property search, market analytics, semantic recommendations,
real-estate knowledge retrieval, and approval-gated email workflows
over real MLS data.

> ✅ Weeks 1–12 built · 🗓️ Live capstone demo via WhatsApp coming up

This project is being developed as part of an AI Agentic Engineering
internship. The system is built incrementally, with new agent
capabilities added each week.

---

## Overview

The project is a conversational real-estate assistant that combines
AI agents with structured MLS data.

Rather than relying on a single agent for every task, the system uses
specialized agents for property search, description-based semantic
search, market analysis, recommendations, knowledge retrieval, and
email drafting. A
multi-agent orchestrator routes each message to the right agent — or
splits mixed questions across several agents in parallel — and the
results are delivered through a WhatsApp interface, with email drafts
that are sent only after explicit human approval.

**Example conversation**

```text
User:  Find me affordable homes in Pasadena and tell me whether prices are rising.
Agent: 🔎 Listings
       🏠 1115 Cordova Street 123, Pasadena
       💰 $369,900 | 0 bd / 1 ba | 481 sq ft
       📸 26 photos | 📅 16 days on market
       ...
       ━━━━━━━━━━
       📊 Pasadena market (last 12 months)
       • Median price: $1,292,385
       • Days on market: 36.7 avg
       • List-to-close: 103%
       📈 Prices are rising (+8.0% over the last few months)
```

---

## 12-Week Roadmap & Current Progress

| Status | Week | Module | Primary Focus | Folder |
|:---:|:---:|---|---|---|
| ✅ | Week 0 | Environment Setup | OpenClaw install, MySQL import, WhatsApp config, API keys | — |
| ✅ | Week 1 | Architecture Fundamentals | OpenClaw runtime, skills, sessions, tool calling, memory | [`week-01-architecture`](week-01-architecture) |
| ✅ | Week 2 | NL Property Search | NLP query parsing over `rets_property` | [`week-02-nlp-search`](week-02-nlp-search) |
| ✅ | Week 3 | Database Integration | Parameterized MySQL queries, pagination, result formatting | [`week-03-mls-database-integration`](week-03-mls-database-integration) |
| ✅ | Week 4 | Conversational Agent | Multi-turn session memory, follow-up handling | [`week-04-search-agent`](week-04-search-agent) |
| ✅ | Week 5 | Market Analytics | SQL aggregations over `california_sold` comps data | [`week-05-market-statistics-agent`](week-05-market-statistics-agent) |
| ✅ | Week 6 | Embeddings & Vector Search | Semantic property matching with Gemini embeddings | [`week-06-embedding-vector-search`](week-06-embedding-vector-search) |
| ✅ | Week 7 | Recommendation Engine | Similarity scoring across `rets_property` & sold comps | [`week-07-recommendation-engine`](week-07-recommendation-engine) |
| ✅ | Week 8 | RAG Pipeline | Document-aware agent with MLS field definitions | [`week-08-rag-pipeline`](week-08-rag-pipeline) |
| ✅ | Week 9 | Multi-Agent Orchestration | Coordinator routing across all specialized agents | [`week-09-multi-agent-orchestration`](week-09-multi-agent-orchestration) |
| ✅ | Week 10 | WhatsApp Layer | End-to-end WhatsApp AI communication interface | [`week-10-whatsapp-layer`](week-10-whatsapp-layer) |
| ✅ | Week 11 | Email Agents & Safety | Automated email workflows with approval guardrails | [`week-11-email-agents-safety`](week-11-email-agents-safety) |
| ✅ | Week 12 | Capstone Demo | Full production multi-agent assistant presentation | [`week-12-capstone`](week-12-capstone) |

Each week's folder has its own `README.md` (what was built, how to run it, test results) and an OpenClaw `SKILL.md`.

---

## Architecture

![Architecture diagram](week-12-capstone/docs/architecture.svg)

```text
                              User
                               │
                               ▼
                  WhatsApp  (OpenClaw channel)
                               │
                               ▼
                    WhatsApp Handler  (Week 10)
          sender sessions · help / reset · approve / cancel
                               │
                               ▼
                Multi-Agent Orchestrator  (Week 9)
          rule-based intent routing · parallel mixed queries
                               │
     ┌──────────────┬──────────┼──────────────┬────────────────┐
     ▼              ▼          ▼              ▼                ▼
 Property        Market     Recommend.       RAG            Email Draft
 Search Agent    Stats      Agent            Agent          Agent
 (Weeks 2–4)     Agent      (Weeks 6–7)      (Week 8)       (Week 11)
     │           (Week 5)       │              │                │
     │              │           │              ▼                ▼
     │              │           │       Knowledge docs    Draft → "approve <ID>"
     │              │           │       (primer, Trestle,  → guardrails → Gmail
     │              │           │        schema, reports)
     └──────────────┴─────┬─────┘
                          ▼
                 MySQL · MLS Data Layer
     rets_property (active listings) · california_sold (sold comps)
```

| Agent | Answers | Data |
|---|---|---|
| Property Search | "Find 3-bed condos in Irvine under $1.2M" (multi-turn follow-ups) | `rets_property` |
| Market Stats | "Is now a good time to buy in San Diego?" | `california_sold`, `rets_property` |
| Recommendation | "Show me listings similar to 1118422731" (with comp-validated price checks) | Gemini embeddings + `california_sold` |
| RAG | "What does DOM mean?" / "What is a list-to-close ratio?" | Indexed reference documents |
| Email Draft | "Email a weekly market report for Irvine to client@example.com" | Both tables |
| Semantic Search | "Modern downtown San Diego condo with city views near the water" | Gemini embeddings of `rets_property` remarks |

---

## Tech Stack

| Area | Tools |
|---|---|
| Agent runtime & channels | OpenClaw (skills, sessions, WhatsApp channel) |
| Agents & orchestration | TypeScript (Node.js, `tsx`), `mysql2` |
| Analytics & ML | Python, pandas, SQLAlchemy, scikit-learn, NumPy |
| Embeddings & generation | Google Gemini (`gemini-embedding-001`, `gemini-2.5-flash`) |
| Database | MySQL (`rets_property`, `california_sold`) |
| Email | nodemailer (Gmail), draft-then-approve workflow |

---

## Safety Guardrails

- **No autonomous email:** every email is saved as a draft and sent only when the requesting user replies exactly `approve <ID>`. Vague replies ("yes", "send it") are refused; drafts expire after 24 hours and can't be sent twice.
- **Sending off by default:** approvals are dry runs until a person sets `EMAIL_SEND_ENABLED=1`.
- **No credentials in output:** emails containing API keys, passwords, or `.env` values are blocked, and all logs are redacted.
- **Bounded data access:** every query is parameterized and capped at 50 rows.
- **Token-aware:** intent routing uses rules instead of an LLM call, and the Gemini-based RAG agent runs only when explicitly enabled (`ALLOW_GEMINI=1`).

---

## Testing

| Week | Test suite | Result |
|---|---|---|
| 2 | NL query parser (10 queries) | 10/10 |
| 8 | RAG pipeline (offline, mock embeddings) | 8/8 |
| 9 | Orchestrator routing & mixed intents | 43/43 |
| 10 | WhatsApp handler & formatting | 18/18 |
| 11 | Email safety guardrails | 29/29 |
| 12 | Capstone: all suites (routing incl. semantic search, WhatsApp, email safety) | 97/97 |

Weeks 4, 5, 7, 9, 10 and 11 were also run end to end against the local MySQL database; transcripts are in the Week 10 and Week 11 folders.

---

## Getting Started

**Requirements:** Node.js, Python 3, MySQL with both MLS tables imported, and OpenClaw.

Environment variables (stored in `~/.openclaw/.env`, never committed):

```text
MYSQL_HOST, MYSQL_USER, MYSQL_PASSWORD, MYSQL_DATABASE
GEMINI_API_KEY
EMAIL_USER, EMAIL_PASSWORD          # Gmail address + app password
EMAIL_SEND_ENABLED=1                # optional: allow approved emails to send
EMAIL_ALLOWED_RECIPIENTS=...        # optional: recipient allowlist
```

Install dependencies inside a week's folder with `npm install` (TypeScript weeks) or a Python virtual environment (Weeks 5–8), then follow that week's `README.md`.

---

## Status & Next Steps

- ✅ **Week 12 Capstone:** integrated assistant, [architecture diagram](week-12-capstone/docs/architecture.svg), [schema annotations](week-12-capstone/docs/schema_annotations.md), [demo script](week-12-capstone/docs/demo_script.md), and [reflection](week-12-capstone/docs/reflection.md).
- 🗓️ **Next:** 5-minute live demo over WhatsApp and the backup demo recording.
- Pending live verification: WhatsApp end-to-end through OpenClaw, Week 8 RAG answers with Gemini, and a real approved email send.
- Known limitations: recommendations cover the 80 listings with cached embeddings; keyword-based routing may miss unusual phrasings.
