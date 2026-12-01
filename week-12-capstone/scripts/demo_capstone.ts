// Capstone demo rehearsal: runs the handbook's 5-minute demo script through the real
// WhatsApp handler, orchestrator, agents and MySQL database, and saves a transcript.
//
// Safe by default:
//   - no WhatsApp connection and no OpenClaw (messages go straight to the handler)
//   - email approvals are ALWAYS dry runs here (nothing is sent)
//   - semantic search and RAG call Gemini only if you run with ALLOW_GEMINI=1
//
// Usage: demo_capstone.ts [output.md]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { onWhatsAppMessage } from "./whatsapp_handler";
import { orchestrate } from "./orchestrator";
import { defaultAgents, geminiAllowed } from "./agents";
import { getSession, clearSession } from "./session";
import { makeEmailCommands } from "./email_commands";
import { DraftStore } from "./email_store";
import { closePool } from "./db";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEMO_SENDER = "+1 555 000 0112"; // fake test number
const DEMO_USER = "whatsapp:15550000112";

type Step = { section: string; seconds: number; message: string | ((ids: string[]) => string) };

// Mirrors "Suggested Live Demo Script (5 minutes)" in the handbook.
const DEMO: Step[] = [
  { section: "1. Mixed-intent query", seconds: 90, message: "Find me affordable homes in Pasadena and tell me whether prices are rising." },
  { section: "2. Multi-turn refinement", seconds: 60, message: "make it under $700k with a pool" },
  { section: "3. Semantic search + recommendation", seconds: 60, message: "Modern downtown San Diego condo with city views near the water" },
  {
    section: "3. Semantic search + recommendation",
    seconds: 0,
    // Live (Gemini on): "similar to the first one" uses the semantic results.
    // Offline: semantic search is off, so ask for a listing that has a cached embedding.
    message: () => (geminiAllowed() ? "Show me homes similar to the first one" : "Show me homes similar to 1087995952"),
  },
  { section: "4. RAG knowledge question", seconds: 30, message: "What's a list-to-close ratio?" },
  { section: "5. Email draft-and-approve", seconds: 60, message: "Email a weekly market report for Pasadena to client@example.com" },
  { section: "5. Email draft-and-approve", seconds: 0, message: (ids) => `approve ${ids[0]}` },
];

async function main() {
  const output = path.resolve(process.argv[2] ?? path.join(__dirname, "../capstone_demo_transcript.md"));
  const draftIds: string[] = [];
  const deps = {
    orchestrate: (text: string, userId: string) => orchestrate(text, userId, { agents: defaultAgents, getSession }),
    clearSession,
    // Rehearsals never send email, even if EMAIL_SEND_ENABLED=1.
    email: makeEmailCommands({ store: new DraftStore(), isSendingEnabled: () => false }),
    style: "native" as const,
  };

  clearSession(DEMO_USER);
  const lines = [
    "# Week 12 — Capstone Demo Rehearsal",
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/demo_capstone.ts\` against the local MySQL database,`,
    "following the handbook's 5-minute demo script. Replies are shown in WhatsApp formatting.",
    "",
    `- Gemini (semantic search + RAG): ${geminiAllowed() ? "ON" : "OFF — those steps show the token-saving message"}`,
    "- Email: dry run (the approval works, nothing is sent)",
    "- WhatsApp/OpenClaw: not used (messages go straight to the handler)",
    "",
  ];

  let lastSection = "";
  try {
    for (const step of DEMO) {
      const message = typeof step.message === "function" ? step.message(draftIds) : step.message;

      if (step.section !== lastSection) {
        lines.push(`## ${step.section} (~${step.seconds}s)`, "");
        console.log(`\n=== ${step.section} ===`);
        lastSection = step.section;
      }

      const started = Date.now();
      const reply = await onWhatsAppMessage(message, DEMO_SENDER, deps);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);

      const created = reply.match(/Draft ([A-Z0-9]{6}) — waiting for your approval/);
      if (created) draftIds.push(created[1]);

      console.log(`\n👤 ${message}\n🤖 (${seconds}s)\n${reply}`);
      lines.push(`**👤 ${message}**`, "", "```text", reply, "```", `_Reply time ${seconds}s_`, "");
    }
  } finally {
    clearSession(DEMO_USER);
    // Remove the rehearsal drafts so they can't be approved later.
    const store = new DraftStore();
    for (const id of draftIds) {
      const d = store.get(id);
      if (d?.status === "pending_approval") store.update(id, { status: "cancelled", note: "demo rehearsal" });
    }
    await closePool();
  }

  fs.writeFileSync(output, lines.join("\n"));
  console.log(`\nTranscript saved to ${output}`);
}

main();
