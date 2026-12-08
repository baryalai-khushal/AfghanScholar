import "dotenv/config";
import { createDb } from "../src/server/db";
import { enrollAdministrator } from "../src/server/admin-enrollment";

async function main() {
  const email = process.env.AUTH_ADMIN_EMAIL;
  if (!email || !process.stdout.isTTY) throw new Error("Use a private interactive terminal and set AUTH_ADMIN_EMAIL.");
  const db = createDb();
  try {
    const uri = await enrollAdministrator(db, email, process.env.AUTH_ROTATE_ADMIN_TOTP === "1");
    process.stdout.write("Provision in the administrator's authenticator, then clear the terminal history.\n" + uri + "\n");
  } finally { await db.$disconnect(); }
}

main().catch(() => {
  console.error("Enrollment did not complete. Check the verified account, configuration, and rotation setting.");
  process.exitCode = 1;
});
