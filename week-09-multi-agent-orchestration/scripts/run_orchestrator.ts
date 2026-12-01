// Single entry point: routes one user message to the right agent(s) and prints the reply.
// Usage: run_orchestrator.ts <userId> "<message>"

import { orchestrate } from "./orchestrator";
import { defaultAgents } from "./agents";
import { getSession } from "./session";
import { closePool } from "./db";

async function main() {
  const userId = process.argv[2];
  const message = process.argv.slice(3).join(" ");

  if (!userId || !message) {
    console.error('Usage: run_orchestrator.ts <userId> "<message>"');
    process.exit(1);
  }

  try {
    const result = await orchestrate(message, userId, { agents: defaultAgents, getSession });

    // Routing info goes to stderr so the reply on stdout stays clean for the user.
    console.error(`[intent: ${result.intent} -> ${result.agents.join(" + ") || "none"}]`);
    console.log(result.response);
  } catch (error) {
    console.error("Orchestration error:", error);
    console.log("Sorry, I hit an issue. Please try again.");
    process.exitCode = 1;
  } finally {
    // Close the MySQL pool so the process exits instead of hanging.
    await closePool();
  }
}

main();
