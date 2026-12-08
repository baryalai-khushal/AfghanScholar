import { Buffer } from "node:buffer";

const env = process.env;
const requirements = [];
const validUrl = (name, protocols) => {
  try { return protocols.includes(new URL(env[name]).protocol); }
  catch { return false; }
};
if (!validUrl("DATABASE_URL", ["postgresql:", "postgres:"])) requirements.push("DATABASE_URL");
if (env.DEPLOY_ROLE === "app" || env.DEPLOY_ROLE === "mailer") {
  try {
    const origin = new URL(env.APP_ORIGIN);
    if (origin.protocol !== "https:" || origin.origin !== env.APP_ORIGIN || origin.username || origin.password) throw Error();
  } catch { requirements.push("APP_ORIGIN"); }
  if (!/^[\da-f]{64}$/i.test(env.AUTH_ENCRYPTION_KEY ?? "")) requirements.push("AUTH_ENCRYPTION_KEY");
}
if (env.DEPLOY_ROLE === "app" && Buffer.byteLength(env.API_CURSOR_SECRET ?? "") < 32) requirements.push("API_CURSOR_SECRET");
if (env.DEPLOY_ROLE === "mailer") {
  if (!validUrl("AUTH_SMTP_URL", ["smtps:", "smtp:"])) requirements.push("AUTH_SMTP_URL");
  if (!env.AUTH_MAIL_FROM?.trim()) requirements.push("AUTH_MAIL_FROM");
}
if (requirements.length) {
  console.error("Missing or invalid configuration:", requirements.join(", "));
  process.exit(1);
}
