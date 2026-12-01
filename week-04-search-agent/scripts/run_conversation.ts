import { conversationalSearch } from "./conversational_search";
import { closePool } from "./db";

async function main() {
  const userId = process.argv[2];
  const message = process.argv.slice(3).join(" ");

  if (!userId || !message) {
    console.error(
      'Usage: run_conversation.ts <userId> "<message>"'
    );
    process.exit(1);
  }

  try {
    const result = await conversationalSearch(userId, message);
    console.log(result.message);
  } catch (error) {
    console.error("Property search failed:", error);
    process.exitCode = 1;
  } finally {
    // Without this the open MySQL pool keeps the process alive and the call hangs.
    await closePool();
  }
}

main();
