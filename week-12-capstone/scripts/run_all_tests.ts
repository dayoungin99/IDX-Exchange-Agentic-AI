// Runs every capstone test suite in its own process and prints a summary.
// No database, Gemini, WhatsApp or real email is used by any suite.
// Run: node --import <tsx loader> scripts/run_all_tests.ts

import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const SUITES = [
  ["Orchestrator routing & mixed intents (Weeks 6-9)", "test_orchestrator.ts"],
  ["WhatsApp handler & formatting (Week 10)", "test_whatsapp.ts"],
  ["Email safety guardrails (Week 11)", "test_email_guardrails.ts"],
] as const;

// Make sure no suite can reach Gemini or send email, whatever the shell has set.
const env = { ...process.env };
delete env.ALLOW_GEMINI;
delete env.GEMINI_API_KEY;
delete env.EMAIL_SEND_ENABLED;

let failedSuites = 0;
const summary: string[] = [];

for (const [name, file] of SUITES) {
  const run = spawnSync(process.execPath, [...process.execArgv, path.join(__dirname, file)], { env, encoding: "utf-8" });
  const output = `${run.stdout}${run.stderr}`;
  const result = output.match(/(\d+)\/(\d+) tests passed/);

  for (const line of output.split("\n")) if (line.startsWith("FAIL")) console.log(`  ${line}`);

  const ok = run.status === 0 && result !== null && result[1] === result[2];
  if (!ok) failedSuites += 1;
  summary.push(`${ok ? "PASS" : "FAIL"}  ${name}: ${result ? `${result[1]}/${result[2]}` : "did not finish"}`);
}

console.log(summary.join("\n"));
console.log(failedSuites ? `\n${failedSuites} suite(s) failed` : "\nAll suites passed");
process.exitCode = failedSuites ? 1 : 0;
