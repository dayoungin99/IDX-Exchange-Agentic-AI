// Terminal tool for a person to review drafts and approve or cancel them.
// Approving here counts as the human approval step (the operator acts for the draft's owner).
//
//   email_cli.ts list                 pending drafts
//   email_cli.ts show <ID>            full text of one draft
//   email_cli.ts preview <ID> [file]  save the HTML version to open in a browser
//   email_cli.ts approve <ID>         send (only if EMAIL_SEND_ENABLED=1, otherwise dry run)
//   email_cli.ts cancel <ID>          discard

import fs from "node:fs";
import { DraftStore } from "./email_store";
import { approveDraft, cancelDraft } from "./email_workflow";
import { sendingEnabled } from "./email_sender";

async function main() {
  const [command, id, file] = process.argv.slice(2);
  const store = new DraftStore();

  switch (command) {
    case "list": {
      const drafts = store.list((d) => d.status === "pending_approval");
      if (drafts.length === 0) console.log("No drafts waiting for approval.");
      for (const d of drafts) console.log(`${d.id}  ${d.createdAt.slice(0, 16)}  ${d.kind}  to ${d.to}  "${d.subject}"  (user ${d.userId})`);
      console.log(`\nSending is ${sendingEnabled() ? "ON" : "OFF (dry run)"}.`);
      return;
    }
    case "show": {
      const d = id && store.get(id);
      if (!d) throw new Error(`No draft ${id}`);
      console.log(`ID: ${d.id}\nStatus: ${d.status}\nTo: ${d.to}\nSubject: ${d.subject}\n\n${d.text}`);
      return;
    }
    case "preview": {
      const d = id && store.get(id);
      if (!d) throw new Error(`No draft ${id}`);
      const out = file ?? `draft_${d.id}.html`;
      fs.writeFileSync(out, d.html);
      console.log(`Saved HTML preview to ${out}`);
      return;
    }
    case "approve": {
      const d = id && store.get(id);
      if (!d) throw new Error(`No draft ${id}`);
      console.log((await approveDraft(d.id, d.userId, { store })).message);
      return;
    }
    case "cancel": {
      const d = id && store.get(id);
      if (!d) throw new Error(`No draft ${id}`);
      console.log(cancelDraft(d.id, d.userId, { store }).message);
      return;
    }
    default:
      console.error("Usage: email_cli.ts list | show <ID> | preview <ID> [file] | approve <ID> | cancel <ID>");
      process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
