// Runs a scripted WhatsApp conversation through the real handler, orchestrator, agents
// and MySQL database, and saves the transcript. No WhatsApp connection, no OpenClaw,
// and no Gemini calls (the RAG agent stays off unless ALLOW_GEMINI=1).
//
// Usage: simulate_whatsapp.ts [output.md]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { onWhatsAppMessage } from "./whatsapp_handler";
import { orchestrate } from "./orchestrator";
import { defaultAgents } from "./agents";
import { getSession, clearSession } from "./session";
import { closePool } from "./db";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// A fake test number, so the demo never mixes with a real user's session.
const DEMO_SENDER = "+1 555 000 0100";

const CONVERSATION = [
  "Hi",
  "Find homes in Irvine",
  "Under $1.2M",
  "Single family with at least 3 beds",
  "Is now a good time to buy in San Diego?",
  "Find me affordable homes in Pasadena and tell me whether prices are rising.",
  "Show me listings similar to 1118422731",
  "What does DOM mean?",
  "<media:image>",
  "reset",
];

async function main() {
  const output = path.resolve(process.argv[2] ?? path.join(__dirname, "../whatsapp_demo_transcript.md"));
  const deps = {
    orchestrate: (text: string, userId: string) => orchestrate(text, userId, { agents: defaultAgents, getSession }),
    clearSession,
    style: "native" as const, // show exactly what WhatsApp displays
  };

  clearSession("whatsapp:15550000100");
  const lines = [
    "# Week 10 — Simulated WhatsApp Conversation",
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/simulate_whatsapp.ts\` against the local MySQL database.`,
    "Replies are shown in WhatsApp's own formatting (`*bold*`). No WhatsApp connection, OpenClaw, or Gemini was used.",
    "",
  ];

  try {
    for (const message of CONVERSATION) {
      const started = Date.now();
      const reply = await onWhatsAppMessage(message, DEMO_SENDER, deps);
      const seconds = ((Date.now() - started) / 1000).toFixed(1);

      console.log(`\n👤 ${message}\n🤖 (${seconds}s)\n${reply}`);
      lines.push(`### 👤 ${message}`, "", "```text", reply, "```", `_${seconds}s, ${reply.length} characters_`, "");
    }
  } finally {
    clearSession("whatsapp:15550000100");
    await closePool();
  }

  fs.writeFileSync(output, lines.join("\n"));
  console.log(`\nTranscript saved to ${output}`);
}

main();
