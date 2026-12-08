import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { cpSync, mkdirSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { resolve } from "node:path";
import { createServer, request } from "node:http";
import { createServer as httpsServer } from "node:https";
const pilotRequire = createRequire(resolve(".npm-cache/pilot/package.json"));
const { SMTPServer } = pilotRequire("smtp-server");
const { simpleParser } = pilotRequire("mailparser");

const origin = "https://localhost:3443";
const upstream = "http://127.0.0.1:3444";
const database = process.env.PILOT_TEST_DATABASE_URL;
if (!database || new URL(database).pathname !== "/afghanscholar_pilot_test" || new URL(database).hostname !== "127.0.0.1") {
  throw Error("The local pilot requires its dedicated loopback database.");
}
const keyFile = resolve(".npm-cache/pilot/localhost.key");
const certFile = resolve(".npm-cache/pilot/localhost.crt");
const tls = { key: readFileSync(keyFile), cert: readFileSync(certFile) };
const standalone = ".next-pilot/standalone";
mkdirSync(standalone + "/.next-pilot", { recursive: true });
cpSync(".next-pilot/static", standalone + "/.next-pilot/static", { recursive: true });
cpSync("public", standalone + "/public", { recursive: true });
const inbox = new Map();
const smtp = new SMTPServer({
  secure: true, ...tls, authOptional: true, disabledCommands: ["STARTTLS", "AUTH"], size: 32 * 1024, disableReverseLookup: true,
  onRcptTo(address, _session, callback) {
    callback(address.address.toLowerCase().endsWith("@example.test") ? undefined : Error("Use an example.test pilot address."));
  },
  onData(stream, session, callback) {
    simpleParser(stream).then(({ text }) => {
      if (!stream.sizeExceeded) {
        const link = text?.match(/https:\/\/localhost:3443\/(en|fa-AF|ps-AF)\/auth\/(verify|reset)#token=[\w-]{43}/)?.[0];
        if (link) for (const { address } of session.envelope.rcptTo) {
          inbox.set(address.toLowerCase(), { link, expires: Date.now() + 25 * 60_000 });
        }
      }
      callback(stream.sizeExceeded ? Error("Message exceeds the local pilot limit.") : undefined);
    }, callback);
  },
});
await new Promise((resolve) => smtp.listen(3445, "127.0.0.1", resolve));

const escape = (s) => s.replace(/[&<>"']/g, (c) => ({
  "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
}[c]));
const mailbox = createServer((req, res) => {
  const url = new URL(req.url, "http://127.0.0.1:3446");
  const email = url.searchParams.get("email")?.toLowerCase() ?? "";
  const item = inbox.get(email);
  const link = item?.expires > Date.now() ? item.link : null;
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'none'; form-action 'self'; frame-ancestors 'none'");
  if (url.pathname === "/message") {
    res.setHeader("Content-Type", "application/json");
    res.end(JSON.stringify({ link }));
  } else {
    res.setHeader("Content-Type", "text/html; charset=utf-8");
    res.end('<title>AfghanScholar pilot mailbox</title><h1>Local pilot mailbox</h1><p>Use a synthetic address ending in @example.test.</p><form><label>Email <input name="email" type="email" required></label> <button>Check inbox</button></form>' +
      (link ? '<p><a href="' + escape(link) + '">Open latest account link</a></p>' : email ? '<p>No current message.</p>' : ''));
  }
});
mailbox.listen(3446, "127.0.0.1");
const proxy = httpsServer({
  ...tls,

}, (incoming, outgoing) => {
  function finish() {
    if (outgoing.destroyed || outgoing.writableEnded) return;
    if (!outgoing.headersSent) outgoing.writeHead(502);
    outgoing.end();
  }
  const forward = request(upstream + incoming.url, {
    method: incoming.method,
    headers: { ...incoming.headers, host: "localhost:3443", "x-forwarded-host": "localhost:3443", "x-forwarded-proto": "https" },
  }, (response) => {
    if (outgoing.destroyed || outgoing.headersSent) { response.resume(); return; }
    response.on("error", finish);
    outgoing.writeHead(response.statusCode ?? 502, response.headers);
    response.pipe(outgoing);
  });
  forward.on("error", finish);
  outgoing.on("close", () => { if (!outgoing.writableEnded) forward.destroy(); });
  incoming.pipe(forward);
});
proxy.listen(3443, "127.0.0.1");
await once(proxy, "listening");
const env = {
  ...process.env, NODE_ENV: "production", DATABASE_URL: database, APP_ORIGIN: origin, HOSTNAME: "127.0.0.1", PORT: "3444", NODE_EXTRA_CA_CERTS: certFile,
  API_CURSOR_SECRET: randomBytes(32).toString("hex"), AUTH_ENCRYPTION_KEY: randomBytes(32).toString("hex"),
  AUTH_SMTP_URL: "smtps://localhost:3445", AUTH_MAIL_FROM: "AfghanScholar Pilot <pilot@example.test>",
  ORCID_MODE: "", DATACITE_MODE: "", OPENALEX_API_KEY: "", SEMANTIC_SCHOLAR_AUTHORIZED: "0", SEMANTIC_SCHOLAR_API_KEY: "",
  NEXT_TELEMETRY_DISABLED: "1", NEXT_PILOT_DIST_DIR: ".next-pilot",
};
const children = [
  spawn(process.execPath, [standalone + "/server.js"], { env, stdio: "inherit", windowsHide: true }),
  spawn(process.execPath, ["--import", "tsx", "scripts/auth-mail.ts"], { env, stdio: "inherit", windowsHide: true }),
];
const stop = () => {
  for (const child of children) child.kill();
  proxy.close(); proxy.closeAllConnections(); mailbox.close(); mailbox.closeAllConnections(); smtp.close();
};
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, stop);
for (const child of children) child.once("exit", (code) => { if (code) { process.exitCode = code; stop(); } });
console.log("Local pilot:", origin + "/en");
console.log("Synthetic mailbox: http://127.0.0.1:3446");
