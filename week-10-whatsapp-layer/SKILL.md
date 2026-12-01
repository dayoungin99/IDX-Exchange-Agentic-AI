---
name: whatsapp-real-estate-assistant
description: Answer every real estate WhatsApp message (property search, market questions, similar listings, terms, email drafts) by running the WhatsApp handler and replying with its formatted output.
---

# WhatsApp Real Estate Assistant

Use this skill for every incoming WhatsApp message about real estate, and for "help", "menu" or "reset".
It runs the Week 9 orchestrator behind a WhatsApp handler that formats replies for phones.

## Execution

Run the handler with the sender's WhatsApp number and the message text exactly as received:

```bash
node --env-file="$HOME/.openclaw/.env" \
--import "$HOME/Desktop/26Fall/IDXExchange-Internship/ai-agentic-engineer/openclaw/node_modules/tsx/dist/loader.mjs" \
{baseDir}/scripts/run_whatsapp.ts "<sender number>" '<message text>'
```

- `<sender number>`: the sender's E.164 number (for example `+15551234567`). Each number gets its own session, so search filters are remembered per person.
- `<message text>`: the user's message unchanged, including short replies like "1.2 million", "3" or "any".

## Replying

- Send the script's output back as your entire reply, unchanged. Do not summarize, add commentary, or reformat it.
- The output is Markdown (`**bold**`); the WhatsApp channel converts it to WhatsApp formatting.
- If the script fails, reply: "Sorry, I hit an issue. Please try again."

## Rules

- Do not answer real estate questions from your own knowledge; always run the script.
- Do not set `ALLOW_GEMINI=1`; the knowledge (RAG) agent stays off until it is tested.
- Never send emails; email drafts stay pending approval.
