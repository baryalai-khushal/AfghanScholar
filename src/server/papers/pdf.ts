import { createHash } from "node:crypto";
import { createConnection } from "node:net";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { z } from "zod";
import type { Database } from "../db";
import { AppError, invalid, missing } from "../errors";
import type { Actor } from "../identity";
import { check, nonempty, uuid } from "../validation";
import { editableStatuses, getSubmission } from "./workflow";

export const maxPdfBytes = 8 * 1024 * 1024;
const unavailable = () => new AppError(503, "PDF_SCAN_UNAVAILABLE", "The file scanner is temporarily unavailable. No file was stored.");
let scans = 0;

export function clamScan(bytes: Uint8Array): Promise<void> {
  const host = process.env.PDF_CLAMAV_HOST;
  const port = Number(process.env.PDF_CLAMAV_PORT ?? 3310);
  if (!host || !Number.isInteger(port) || port < 1 || port > 65535) throw unavailable();
  return new Promise((resolve, reject) => {
    const socket = createConnection({ host, port }, () => {
      socket.write("zINSTREAM\0");
      for (let offset = 0; offset < bytes.length; offset += 65536) {
        const chunk = bytes.subarray(offset, offset + 65536);
        const length = Buffer.alloc(4);
        length.writeUInt32BE(chunk.length);
        socket.write(length);
        socket.write(chunk);
      }
      socket.write(Buffer.alloc(4));
    });
    let response = "";
    const deadline = setTimeout(() => { reject(unavailable()); socket.destroy(); }, 15000);
    socket.once("error", () => reject(unavailable()));
    socket.once("close", () => { clearTimeout(deadline); reject(unavailable()); });
    socket.on("data", (data: Buffer) => {
      response += data.toString("utf8");
      if (response.length > 1024) { reject(unavailable()); socket.destroy(); return; }
      if (!response.includes("\0")) return;
      if (response.trim().replace(/\0/g, "") === "stream: OK") resolve();
      else if (/ FOUND\0/.test(response)) reject(invalid("The PDF failed malware scanning."));
      else reject(unavailable());
      socket.destroy();
    });
  });
}

const unsupported = () => invalid("The PDF is encrypted, damaged, too complex, or contains active content.");

function parseIsolated(bytes: Uint8Array) {
  return new Promise<void>((resolve, reject) => {
    const worker = spawn(process.execPath, ["--max-old-space-size=128", join(process.cwd(), "scripts", "verify-pdf.cjs")], {
      stdio: ["pipe", "ignore", "ignore"], windowsHide: true,
      env: { NODE_ENV: process.env.NODE_ENV, ...(process.platform === "win32" ? { SystemRoot: process.env.SystemRoot } : {}) },
    });
    const timer = setTimeout(() => { worker.kill(); reject(unsupported()); }, 5000);
    worker.stdin.on("error", () => { /* A closed parser is handled by the exit listener. */ });
    worker.once("error", () => { clearTimeout(timer); reject(unavailable()); });
    worker.once("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(code === 1 ? unavailable() : unsupported());
    });
    worker.stdin.end(bytes);
  });
}

export async function validatePdf(bytes: Uint8Array, scan = clamScan) {
  if (bytes.byteLength > maxPdfBytes) throw new AppError(413, "PDF_TOO_LARGE", "The PDF exceeds 8 MiB.");
  const buffer = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (!/^%PDF-[12]\.\d\b/.test(buffer.subarray(0, 20).toString("ascii")) ||
    !/%%EOF[\s\0]*$/.test(buffer.subarray(-1024).toString("ascii"))) throw invalid("Select a valid PDF file.");
  if (scans >= 2) throw unavailable();
  scans++;
  try {
    await scan(bytes);
    await parseIsolated(bytes);
  } finally { scans--; }
}

export async function readPdfUpload(request: Request) {
  if (request.headers.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/pdf") {
    throw new AppError(415, "UNSUPPORTED_MEDIA_TYPE", "Use application/pdf.");
  }
  const tooLarge = () => new AppError(413, "PDF_TOO_LARGE", "The PDF exceeds 8 MiB.");
  if (Number(request.headers.get("Content-Length")) > maxPdfBytes) throw tooLarge();
  if (!request.body) throw invalid("Select a PDF file.");
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      length += chunk.value.byteLength;
      if (length > maxPdfBytes) { await reader.cancel().catch(() => undefined); throw tooLarge(); }
      chunks.push(chunk.value);
    }
    return Buffer.concat(chunks);
  } finally { reader.releaseLock(); }
}

const fileInfo = z.strictObject({
  filename: nonempty(250).refine((name) => /\.pdf$/i.test(name) && !/[\\/\u0000-\u001f\u007f]/.test(name)),
  rights: nonempty(500), attested: z.literal(true), version: z.number().int().min(1).max(2147483646),
});

export async function storeSubmissionPdf(db: Database, actor: Actor, submissionId: string, raw: unknown,
  bytes: Uint8Array, scan?: (buffer: Uint8Array) => Promise<void>) {
  const fields = check(fileInfo, raw);
  const submission = await getSubmission(db, actor, submissionId);
  if (!editableStatuses.some((status) => status === submission.status) || submission.version !== fields.version) {
    throw new AppError(412, "STALE_VERSION", "The submission has changed. Reload before continuing.");
  }
  await validatePdf(bytes, scan);
  const stored = { filename: fields.filename, rights: fields.rights, bytes: new Uint8Array(bytes),
    sizeBytes: bytes.byteLength, sha256: createHash("sha256").update(bytes).digest("hex"), scannedAt: new Date() };
  return db.$transaction(async (tx) => {
    const updated = await tx.paperSubmission.updateMany({
      where: { id: submissionId, ownerId: actor.userId, version: fields.version, status: { in: [...editableStatuses] } },
      data: { version: { increment: 1 } },
    });
    if (!updated.count) throw new AppError(412, "STALE_VERSION", "The submission has changed. Reload before continuing.");
    return tx.submissionPdf.upsert({ where: { submissionId }, create: { ...stored, submissionId }, update: stored,
      select: { id: true, filename: true, sizeBytes: true } });
  });
}

export async function removeSubmissionPdf(db: Database, actor: Actor, submissionId: string, version: number) {
  await getSubmission(db, actor, submissionId);
  check(fileInfo.shape.version, version);
  await db.$transaction(async (tx) => {
    const updated = await tx.paperSubmission.updateMany({
      where: { id: submissionId, ownerId: actor.userId, version, status: { in: [...editableStatuses] } },
      data: { version: { increment: 1 } },
    });
    if (!updated.count) throw new AppError(412, "STALE_VERSION", "The submission has changed. Reload before continuing.");
    await tx.submissionPdf.deleteMany({ where: { submissionId } });
  });
}

const fileSelect = { id: true, filename: true, bytes: true, sizeBytes: true } as const;

export async function submissionPdf(db: Database, actor: Actor, id: string, admin = false) {
  await getSubmission(db, actor, id, admin);
  const file = await db.submissionPdf.findUnique({ where: { submissionId: id }, select: fileSelect });
  if (!file) throw missing();
  return file;
}

export async function publicPdf(db: Database, workId: string, id: string) {
  const file = await db.submissionPdf.findFirst({
    where: { id: check(uuid, id), submission: { status: "APPROVED", workId: check(uuid, workId), work: { status: "PUBLISHED" } } },
    select: fileSelect,
  });
  if (!file) throw missing();
  return file;
}

export function pdfResponse(file: Awaited<ReturnType<typeof publicPdf>>, download: boolean) {
  const encoded = encodeURIComponent(file.filename).replace(/['()*]/g, (c) => "%" + c.charCodeAt(0).toString(16));
  return new Response(new Uint8Array(file.bytes), { headers: {
    "Content-Type": "application/pdf",
    "Content-Length": String(file.sizeBytes),
    "Content-Disposition": (download ? "attachment" : "inline") + "; filename*=UTF-8''" + encoded,
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'; sandbox",
    "Referrer-Policy": "no-referrer",
    "X-Frame-Options": "DENY",
  } });
}
