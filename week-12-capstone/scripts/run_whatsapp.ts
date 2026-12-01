// Entry point for the OpenClaw WhatsApp skill.
// Usage: run_whatsapp.ts <senderNumber> "<message>" [--native]
//   --native  prints WhatsApp's own *bold* syntax (for previews without OpenClaw)

import { onWhatsAppMessage } from "./whatsapp_handler";
import { orchestrate } from "./orchestrator";
import { defaultAgents } from "./agents";
import { getSession, clearSession } from "./session";
import { closePool } from "./db";
import { makeEmailCommands } from "./email_commands";

async function main() {
  const args = process.argv.slice(2);
  const native = args.includes("--native");
  const [sender, ...rest] = args.filter((a) => a !== "--native");
  const message = rest.join(" ");

  if (!sender || !message) {
    console.error('Usage: run_whatsapp.ts <senderNumber> "<message>" [--native]');
    process.exit(1);
  }

  try {
    const reply = await onWhatsAppMessage(message, sender, {
      orchestrate: (text, userId) => orchestrate(text, userId, { agents: defaultAgents, getSession }),
      clearSession,
      email: makeEmailCommands(),
      style: native ? "native" : "markdown",
    });
    console.log(reply);
  } finally {
    // Close the MySQL pool so the process exits instead of hanging.
    await closePool();
  }
}

main();
