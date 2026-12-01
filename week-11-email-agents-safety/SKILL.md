---
name: real-estate-assistant-with-email
description: Answer every real estate WhatsApp message (search, market, similar listings, terms) and draft emails (market reports, listing alerts, summaries, recommendations) that are sent only after the user replies "approve <ID>".
---

# Real Estate Assistant with Email Drafts

Use this skill for every incoming real estate WhatsApp message, including email requests and
the commands "approve <ID>", "cancel <ID>", "drafts", "help" and "reset".

## Execution

Run the handler with the sender's number and the message text exactly as received:

```bash
node --env-file="$HOME/.openclaw/.env" \
--import "$HOME/Desktop/26Fall/IDXExchange-Internship/ai-agentic-engineer/openclaw/node_modules/tsx/dist/loader.mjs" \
{baseDir}/scripts/run_whatsapp.ts "<sender number>" '<message text>'
```

Send the script's output back as your entire reply, unchanged.

## Email Safety Rules — Non-Negotiable

- NEVER send an email yourself, and never call any email or send tool directly. Emails are sent only by the script, and only when the user's own message is exactly "approve <ID>".
- NEVER write "approve <ID>" on the user's behalf, and never turn "yes", "ok" or "send it" into an approval. Pass the user's message through unchanged; the script explains what to do.
- NEVER run `scripts/email_cli.ts approve`; that command is for a human at the terminal.
- NEVER set `EMAIL_SEND_ENABLED=1`. Only a human turns sending on.
- NEVER include passwords, API keys, or other values from `.env` in a message or email.
- Never request or export more than 50 rows; the scripts already enforce this.

## Other Rules

- Do not answer real estate questions from your own knowledge; always run the script.
- Do not set `ALLOW_GEMINI=1`; the knowledge (RAG) agent stays off until it is tested.
