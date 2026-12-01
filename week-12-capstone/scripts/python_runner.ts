import { execFile } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// The submission folder that holds every week's project. Defaults to two levels up
// from this file; set IDX_SUBMISSION_DIR if the scripts run from somewhere else
// (for example a copy inside ~/.openclaw/workspace/skills).
export const SUBMISSION_DIR = process.env.IDX_SUBMISSION_DIR
  ? path.resolve(process.env.IDX_SUBMISSION_DIR)
  : path.resolve(__dirname, "../..");

export function submissionPath(...parts: string[]): string {
  return path.join(SUBMISSION_DIR, ...parts);
}

// Run a Python script and return its stdout.
export function runPython(
  pythonBin: string,
  script: string,
  args: string[],
  timeoutMs = 120_000
): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      pythonBin,
      [script, ...args],
      { cwd: path.dirname(script), timeout: timeoutMs, maxBuffer: 10 * 1024 * 1024 },
      (error, stdout, stderr) => {
        if (error) {
          const lastLine = String(stderr).trim().split("\n").pop() || error.message;
          reject(new Error(lastLine));
          return;
        }
        resolve(String(stdout));
      }
    );
  });
}

// Python's json.dumps can print NaN, which is not valid JSON; treat it as null.
export function parseJsonOutput<T>(stdout: string): T {
  return JSON.parse(stdout.replace(/\bNaN\b/g, "null")) as T;
}
