# Written Reflection

## What I Built

Over twelve weeks I built a multi-agent real estate assistant on OpenClaw. A WhatsApp
message goes through a message handler and an orchestrator to six specialized agents —
property search, semantic search, market statistics, recommendations, RAG knowledge, and
email drafting. They work with two MLS tables: 55,212 active listings (`rets_property`)
and 98,552 sold transactions (`california_sold`). The final system passes 97 automated
tests for routing, WhatsApp formatting, and email safety.

## What Worked

**Building in weekly layers.** Each week added one layer on top of the previous one: the
query parser (Week 2), the database layer (Week 3), conversation memory (Week 4), the
orchestrator (Week 9), WhatsApp (Week 10), and email (Week 11). Because every layer was
already tested, the capstone was mostly about connecting the pieces, not rewriting them.

**Routing with rules instead of an LLM.** The orchestrator decides which agent should
answer by using keyword rules. This makes routing instant, predictable, easy to test, and
free — no tokens are spent just to decide where a message goes. A mixed question such as
"Find affordable homes in Pasadena and tell me whether prices are rising" is split between
the search agent and the market agent, which run at the same time.

**Testing with stand-ins.** Mock agents, a fake mail sender, and mock embeddings let me
test the orchestration and the safety rules without the database, without Gemini, and
without sending real email. This kept the tests fast and free, and it let me check
situations that are hard to create for real, such as two approvals arriving at once.

**Safety built into the design.** An email is only a draft until the same user replies
exactly `approve <ID>`. Replies like "yes" or "send it" are refused, drafts expire after 24
hours, emails that contain passwords or API keys are blocked, logs hide secrets, every
query returns at most 50 rows, and sending is turned off unless I turn it on.

## What Was Hard

**API cost and background usage.** My Gemini tokens were being used even when I was not
using the assistant. The cause was OpenClaw running in the background for weeks, where its
agent can call the model on its own. I learned to stop OpenClaw when I am not testing, to
put every feature that calls Gemini behind an explicit switch (`ALLOW_GEMINI`), and to
postpone the live WhatsApp and RAG tests until the rest of the system was finished and
tested offline.

**Real data is messy.** Yes/no fields such as `PoolPrivateYN` are stored as `'1'`, not
`"True"`, so searches "with a pool" silently returned nothing for several weeks. Close
dates are stored as text and include typos such as the year 2072. The two tables share no
listings at all, so sold comps had to be matched by city and home size instead of by
listing ID. None of these problems caused an error — they only produced wrong or empty
results, which made them hard to notice.

**The limits of a regex parser.** The rule-based parser handled the test queries, but the
conversation got stuck when users gave short answers such as "1.2 million" or "3". I fixed
this by reading short replies as answers to the question the agent had just asked.

**Limited embeddings.** Because of API limits, only 80 listings have embeddings, so
semantic search and recommendations only cover a small and scattered sample of the market.

**Deciding what to publish.** Preparing the GitHub repository made me think about what
belongs in public: course documents, demo transcripts with real listing data, and even a
fake test key that GitHub's secret scanning flagged as a leaked Google API key. I learned
that deleting a file does not remove it from the commit history.

## What I Would Change

- **Embed all active listings** in batches and store the vectors in a vector database
  (for example pgvector or FAISS) instead of a JSON file, so semantic search and
  recommendations cover the whole market.
- **Share code instead of copying it.** Each week copied the previous week's scripts, so
  the same bug (like the pool filter) had to be fixed in several folders. One shared
  package with tests that run automatically would prevent this.
- **Check the real data first.** Before writing filters, I would look at the actual values
  in each column instead of trusting the documentation.
- **Use an LLM only as a fallback for routing**, when the keyword rules cannot classify a
  message. Unusual phrasings would still work, while most messages stay free.
- **Plan the live tests with a token budget** from the start, so testing with real APIs is
  deliberate instead of happening in the background.
- **Add proper configuration and type checking**: a TypeScript build step, and settings for
  paths and credentials instead of paths that only work on my computer.

## What I Learned

- **Most of an agent system is ordinary engineering around the model.** Routing, session
  state, data access, formatting, and safety rules made up most of the work, and they
  decide whether the assistant is reliable.
- **Cost and safety are design requirements, not extras.** Deciding early which actions
  need human approval and which features may spend tokens made the system safer and
  cheaper to run.
- **Test against reality, not only against expectations.** The tests passed while pool
  searches were returning nothing; only looking at the real data showed the problem.
