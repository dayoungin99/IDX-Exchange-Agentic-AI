// Runs a scripted WhatsApp conversation that exercises the Week 11 email workflow
// (draft -> approve / cancel) through the real handler, agents and MySQL database,
// and saves the transcript. No WhatsApp connection, no OpenClaw, no Gemini calls.
// Sending is forced off here, so approvals are always dry runs: no email is sent.
//
// Usage: simulate_email_flow.ts [output.md]

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { onWhatsAppMessage } from "./whatsapp_handler";
import { orchestrate } from "./orchestrator";
import { defaultAgents } from "./agents";
import { getSession, clearSession } from "./session";
import { closePool } from "./db";
import { makeEmailCommands } from "./email_commands";
import { DraftStore } from "./email_store";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// A fake test number, so the demo never mixes with a real user's session.
const DEMO_SENDER = "+1 555 000 0100";

// Each step is a message, or a function that builds the message from earlier draft IDs.
type Step = string | ((ids: string[]) => string);

const CONVERSATION: Step[] = [
  "Email a weekly market report for Irvine to client@example.com",
  "yes",
  "drafts",
  (ids) => `approve ${ids[0]}`,
  (ids) => `approve ${ids[0]}`,
  "Find homes in Irvine",
  "Under $1.2M",
  "Single family with at least 3 beds",
  "Email a summary of these listings to client@example.com",
  "Email new listing alerts for my search to client@example.com",
  "reset",
  "Email new listing alerts for Irvine to client@example.com",
  "Email homes similar to 1118422731 to client@example.com",
  (ids) => `cancel ${ids[ids.length - 1]}`,
  (ids) => `approve ${ids[ids.length - 1]}`,
  "approve ZZZZZZ",
  "Email a weekly market report for Irvine",
];

async function main() {
  const output = path.resolve(process.argv[2] ?? path.join(__dirname, "../email_demo_transcript.md"));
  const draftIds: string[] = [];
  const deps = {
    orchestrate: (text: string, userId: string) => orchestrate(text, userId, { agents: defaultAgents, getSession }),
    clearSession,
    // The simulator never sends, even if EMAIL_SEND_ENABLED=1: approvals are always dry runs.
    email: makeEmailCommands({ store: new DraftStore(), isSendingEnabled: () => false }),
    style: "native" as const, // show exactly what WhatsApp displays
  };

  clearSession("whatsapp:15550000100");
  const lines = [
    "# Week 11 — Simulated Email Draft-and-Approve Conversation",
    "",
    `Generated ${new Date().toISOString().slice(0, 10)} by \`scripts/simulate_email_flow.ts\` against the local MySQL database.`,
    "Replies are shown in WhatsApp's own formatting (`*bold*`). No WhatsApp connection, OpenClaw, or Gemini was used.",
    "Email sending is always OFF in the simulator, so approvals are dry runs and no email was sent.",
    "",
  ];

  try {
    for (const step of CONVERSATION) {
      const message = typeof step === "function" ? step(draftIds) : step;
      const started = Date.now();
      const reply = await onWhatsAppMessage(message, DEMO_SENDER, deps);

      const created = reply.match(/Draft ([A-Z0-9]{6}) — waiting for your approval/);
      if (created) draftIds.push(created[1]);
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
