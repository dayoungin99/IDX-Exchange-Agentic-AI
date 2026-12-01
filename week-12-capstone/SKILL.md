---
name: real-estate-capstone
description: IDX multi-agent real estate assistant. Handles every real estate WhatsApp message — property search, description-based search, market questions, similar listings, real estate terms, and email drafts that are sent only after the user replies "approve <ID>".
---

# IDX Real Estate Assistant (Capstone)

Use this skill for every incoming real estate WhatsApp message, including follow-up replies
("1.2 million", "3", "any") and the commands "help", "reset", "drafts", "approve <ID>" and "cancel <ID>".

## Execution

Run the handler with the sender's number and the message text exactly as received:

```bash
node --env-file="$HOME/.openclaw/.env" \
--import "$HOME/Desktop/26Fall/IDXExchange-Internship/ai-agentic-engineer/openclaw/node_modules/tsx/dist/loader.mjs" \
"$HOME/Desktop/26Fall/IDXExchange-Internship/ai-agentic-engineer/submission/week-12-capstone/scripts/run_whatsapp.ts" "<sender number>" '<message text>'
```

- `<sender number>`: the sender's E.164 number, e.g. `+15551234567` (one session per person).
- `<message text>`: the user's message unchanged.
- Send the script's output back as your entire reply, unchanged. It is Markdown; the WhatsApp channel converts it.
- If the script fails, reply: "Sorry, I hit an issue. Please try again."

## Rules — Non-Negotiable

- Always run the script; never answer real estate questions from your own knowledge.
- NEVER send email yourself or call any email tool. Emails are sent only by the script, and only when the user's own message is exactly "approve <ID>".
- NEVER write "approve <ID>" on the user's behalf, and never turn "yes", "ok" or "send it" into an approval.
- NEVER run `scripts/email_cli.ts approve`; it is for a human at the terminal.
- NEVER change `ALLOW_GEMINI`, `EMAIL_SEND_ENABLED` or `EMAIL_ALLOWED_RECIPIENTS`; only a human sets them.
- NEVER include passwords, API keys or other `.env` values in a reply or email.
- Never request or export more than 50 rows; the scripts enforce this.
