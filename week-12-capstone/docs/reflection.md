# Written Reflection — DRAFT

> **Draft for you to edit.** The facts below come from the project's code, tests and logs.
> The reflection should be in your own voice: rewrite the sentences, keep what matches your
> experience, and fill in the `[ ]` prompts with your own thoughts. Delete this note when done.

## What I Built

Over twelve weeks I built a multi-agent real estate assistant on OpenClaw. A WhatsApp message
goes through a handler and an orchestrator to six specialized agents — property search,
semantic search, market statistics, recommendations, RAG knowledge, and email drafting —
backed by two MLS tables (55,212 active listings and 98,552 sold transactions).
The final system passes 97 automated tests across routing, WhatsApp formatting and email safety.

## What Worked

- **Building in weekly layers.** Each week reused the previous one (parser → database layer →
  conversation → orchestrator → WhatsApp → email), so the capstone was an integration, not a rewrite.
- **Rule-based routing.** Classifying intent with keyword rules instead of an LLM call made routing
  instant, predictable, testable, and free of token cost; mixed questions run agents in parallel.
- **Testing with stand-ins.** Mock agents, fake mail transports and mock embeddings let me test the
  orchestration and safety logic without the database, Gemini, or sending real email.
- **Safety by design.** Emails are drafts until an exact `approve <ID>` from the same user; secrets
  are blocked and redacted; queries are capped at 50 rows; sending is off by default.
- [ ] *Your own example: a moment where something clicked or worked better than expected.*

## What Was Hard

- **API cost and background usage.** Gemini tokens were being used even when I wasn't actively
  using the assistant, because OpenClaw kept running in the background. I learned to keep it stopped
  when not testing and to put every Gemini-calling feature behind an explicit switch (`ALLOW_GEMINI`).
- **Real data is messy.** Yes/no flags were stored as `'1'` instead of `"True"`, so "with a pool"
  searches silently returned nothing; sold dates are text and include typos such as 2072; and the
  two tables share no listings, so comps had to be matched by city and size instead of by ID.
- **Regex parsing limits.** The rule-based parser handled the test queries, but short replies like
  "1.2 million" or "3" originally left the conversation stuck until follow-up answers were handled
  in context.
- **Limited embeddings.** Only 80 listings had embeddings (API quota), so recommendations and semantic
  search cover a small, scattered sample.
- [ ] *Your own challenge and how you worked through it.*

## What I Would Change

- **Embed all active listings** in batches and store them in a vector database (e.g. pgvector or a
  FAISS index) instead of a JSON file, so semantic search and recommendations cover the full market.
- **Share code instead of copying it.** Each week copied the previous week's scripts; a single package
  with tests run in CI would avoid fixing the same bug in several folders (as happened with the pool filter).
- **Validate data assumptions first.** Profile each column's real values before writing filters.
- **Add an LLM fallback for routing** only when the keyword rules return "unknown", to handle unusual
  phrasings while keeping most messages free.
- **Type-check and configure properly:** a TypeScript build step, and configuration for paths and
  credentials instead of hard-coded local paths.
- [ ] *Anything you would do differently in how you planned or tested the work.*

## What I Learned

- [ ] *Two or three takeaways in your own words — e.g. about agent design, working with real data,
  cost/safety trade-offs, or testing AI systems.*
