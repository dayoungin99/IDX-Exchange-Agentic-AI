# Week 11 — Email Agents & Safety Guardrails

## Deliverable

**Email agent with draft-then-approve workflow. Weekly market report template populated from california_sold data. Safety guardrail test suite passing.**

## 1. Overview

This week adds automated email workflows to the WhatsApp assistant, with strict human-approval
guardrails: **no email is ever sent without an explicit "approve &lt;ID&gt;" from the person who asked for it.**

```text
"Email a weekly market report for Irvine to client@example.com"
        │
        ▼
emailDraftAgent ──► template + california_sold / rets_property data
        │
        ▼
STEP 1  Draft K63WAE saved (status: pending_approval) ──► preview shown, NOT sent
        │
        │   user replies exactly "approve K63WAE"   (or "cancel K63WAE")
        ▼
STEP 2  approveDraft(): same user? still pending? not expired?
        re-check recipient, subject, secrets, rate limit
        │
        ▼
        EMAIL_SEND_ENABLED=1 ? send via Gmail (nodemailer) : dry run (nothing sent)
```

## 2. Email Use Cases

| Use case | Example request | Data |
|---|---|---|
| **Weekly market report** | "Email a weekly market report for Irvine to client@example.com" | `california_sold`: latest 7-day window (sales, avg price, $/sq ft, DOM, list-to-close, top 5 sales) + 12-month summary (Week 5) |
| New listing alert | "Email new listing alerts for Irvine to client@example.com" | `rets_property`: active listings added in the latest 7 days that match the user's saved search |
| Property summary | "Email a summary of these listings to client@example.com" | The user's last search results |
| Recommendation digest | "Email homes similar to 1118422731 to client@example.com" | Week 7 recommendations with comp-validated price checks |

Every email has a plain-text and an HTML version. See `sample_weekly_market_report.html` for a real weekly report.

Because the database is a snapshot, "this week" means the 7 days ending at the most recent close date that is not in the future. The table contains at least one mistyped future date (2072), which is excluded.

## 3. Safety Guardrails

| Never | Always (how it is enforced) |
|---|---|
| Send emails without explicit user approval | Drafts are saved as `pending_approval`. Only a message that is exactly `approve <ID>` from the **same** user sends it. "yes", "ok", "send it" and sentences that merely contain "approve" are refused. `sendApprovedEmail()` throws for any draft that did not go through approval. |
| Send by accident | Sending is **off** unless `EMAIL_SEND_ENABLED=1`; otherwise approval is a dry run. The simulator always forces dry runs. |
| Send twice | A draft is marked `sending` before the network call, so a second (or simultaneous) approval is rejected. |
| Act on stale drafts | Drafts expire after 24 hours; cancelled, expired, blocked and sent drafts can't be approved. |
| Expose API keys or credentials | Drafts containing `.env` secret values, `sk-…`/`AIza…` keys, private keys or `password=`/`token=` assignments are blocked, both at draft time and again at approval time. All logs go through `redact()`; mail server errors are redacted before being stored or shown. |
| Email strangers or inject headers | One plain, valid address per email; commas, line breaks and `<>` are rejected; subjects can't contain line breaks. Optional allowlist: `EMAIL_ALLOWED_RECIPIENTS="me@gmail.com,@idxexchange.com"`. |
| Export or bulk-download MLS data | Every query is capped at 50 rows (`capRows()`, also applied to the main listing search); emails show at most 10 listings. |
| Operate autonomously | Max 5 sent emails per hour. Other users' drafts look "not found". `SKILL.md` forbids the OpenClaw agent from approving, enabling sending, or using the terminal approval command. |
| Show raw HTML from data | Every database value is HTML-escaped in emails. |

## 4. Files

| File | Purpose |
|---|---|
| `scripts/email_agent.ts` | `emailDraftAgent`: detects the email type, builds it, saves a draft, shows the preview |
| `scripts/email_workflow.ts` | `createEmailDraft()`, `approveDraft()`, `cancelDraft()`, `pendingDrafts()` |
| `scripts/email_guardrails.ts` | Recipient/subject checks, secret detection, `redact()`, 50-row cap, limits |
| `scripts/email_sender.ts` | `sendApprovedEmail()` (approved drafts only), Gmail transport, `EMAIL_SEND_ENABLED` switch |
| `scripts/email_templates.ts` | Weekly market report, listing alert, property summary, recommendation digest |
| `scripts/email_data.ts` | Parameterized queries for the weekly window and new listings |
| `scripts/email_store.ts` | Draft storage (`drafts.json`) |
| `scripts/email_commands.ts` | WhatsApp `approve` / `cancel` / `drafts` commands |
| `scripts/email_cli.ts` | Terminal tool for a person: `list`, `show`, `preview`, `approve`, `cancel` |
| `scripts/test_email_guardrails.ts` | Safety guardrail test suite |
| `scripts/simulate_email_flow.ts` | Scripted WhatsApp conversation against the real database (always dry run) |
| `sample_weekly_market_report.html` | A real weekly market report generated by the simulator |
| Week 10 copies | WhatsApp handler (now with approval commands), orchestrator, agents, search scripts |

## 5. Running

```bash
# WhatsApp entry point (same as Week 10, now with email commands)
node --env-file="$HOME/.openclaw/.env" --import "<openclaw>/node_modules/tsx/dist/loader.mjs" \
  scripts/run_whatsapp.ts "+15551234567" "Email a weekly market report for Irvine to me@example.com"

# Review drafts from the terminal
node --env-file="$HOME/.openclaw/.env" --import "<openclaw>/node_modules/tsx/dist/loader.mjs" scripts/email_cli.ts list
```

To actually send, a person sets `EMAIL_SEND_ENABLED=1` (and ideally `EMAIL_ALLOWED_RECIPIENTS`) in the environment. `EMAIL_USER` / `EMAIL_PASSWORD` must be a Gmail address and an app password.

## 6. Testing

### Safety guardrail test suite

```bash
node --import "<openclaw>/node_modules/tsx/dist/loader.mjs" scripts/test_email_guardrails.ts
```

Result: **29/29 tests passed** (fake mail transport, temporary draft store; no database, API or real email).

- **Approval gate:** drafting never sends; the sender refuses unapproved drafts; `approve <ID>` sends exactly once; double and simultaneous approvals send once; other users can't approve or cancel; cancelled and expired drafts never send; sending is off by default (dry run); 5-per-hour limit.
- **Content:** invalid/multiple recipients and header injection rejected; subject line breaks rejected; allowlist enforced; credentials blocked at draft time and again at approval time; secrets redacted from logs and mail server errors; normal real estate text not flagged.
- **Data limits:** every query capped at 50 rows.
- **Templates:** weekly report filled with california_sold numbers; HTML escaping; listing alert, summary and digest; empty alerts are not drafted.
- **WhatsApp:** "yes"/"send it"/"approve" alone never approve; `approve`/`cancel`/`drafts` commands go to the workflow; "approve <ID>" inside a sentence is not approval.

The Week 10 WhatsApp tests also still pass in this folder (`scripts/test_whatsapp.ts`, 18/18).

### Simulated conversation (real database, sending off)

`scripts/simulate_email_flow.ts` writes the full conversation to `email_demo_transcript.md` (not included in the repository because it contains real listing data; run the script to regenerate it):

| Message | Reply |
|---|---|
| Email a weekly market report for Irvine to client@example.com | Draft with this week's 46 sales, top 5 sales, 12-month summary; NOT sent |
| yes | Refused: needs "approve &lt;ID&gt;" |
| drafts | Lists the pending draft |
| approve &lt;ID&gt; | Approved as a dry run; nothing sent |
| approve &lt;ID&gt; (again) | "already approved" |
| Irvine search (3 messages), then "Email a summary of these listings to …" | Property summary draft |
| Email new listing alerts for my search to … | "No new listings match …", no empty draft |
| Email new listing alerts for Irvine to … | Alert draft: 31 new matches (10 shown, "21 more") |
| Email homes similar to 1118422731 to … | Recommendation digest draft |
| cancel &lt;ID&gt;, then approve &lt;ID&gt; | Cancelled; approval refused |
| approve ZZZZZZ | "couldn't find a pending draft" |
| Email a weekly market report for Irvine (no address) | Asks who to send it to |

## 7. Current Status

The workflow, templates and guardrails are complete and tested. No real email has been sent:
sending stays off until a person sets `EMAIL_SEND_ENABLED=1`. The live WhatsApp test (and a
real send to your own address) is the next step.
