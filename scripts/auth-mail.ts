import "dotenv/config";
import { setTimeout } from "node:timers/promises";
import { createDb } from "../src/server/db";
import { deliverAuthMail, pruneAuthState, smtpSender } from "../src/server/auth-mail";

async function main() {
  const send = smtpSender();
  const db = createDb();
  let stopped = false;
  for (const event of ["SIGTERM", "SIGINT"] as const) process.once(event, () => { stopped = true; });
  try {
    let nextPrune = 0;
    while (!stopped) {
      if (Date.now() >= nextPrune) {
        await pruneAuthState(db);
        nextPrune = Date.now() + 60000;
      }
      if (!(await deliverAuthMail(db, send))) await setTimeout(1500);
    }
  } finally { await db.$disconnect(); }
}

main().catch(() => { console.error("Authentication mail worker failed. Check its service configuration."); process.exitCode = 1; });
