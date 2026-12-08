import { createCipheriv, createDecipheriv, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { AppError } from "./errors";

const cost = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
let running = 0;

async function derive(password: string, salt: Buffer) {
  if (running >= 4) throw new AppError(429, "TRY_LATER", "Try again in a moment.");
  running++;
  try {
    return await new Promise<Buffer>((resolve, reject) =>
      scrypt(password, salt, 64, cost, (error, result) => error ? reject(error) : resolve(result)));
  } finally { running--; }
}

export async function hashPassword(password: string) {
  const salt = randomBytes(16);
  return "scrypt-v1$" + salt.toString("hex") + "$" + (await derive(password, salt)).toString("hex");
}

export async function verifyPassword(password: string, stored: string | null | undefined) {
  const fields = /^scrypt-v1\$([0-9a-f]{32})\$([0-9a-f]{128})$/.exec(stored ?? "");
  const candidate = await derive(password, fields ? Buffer.from(fields[1], "hex") : Buffer.alloc(16, 101));
  return Boolean(fields && timingSafeEqual(candidate, Buffer.from(fields[2], "hex")));
}

function encryptionKey() {
  const key = process.env.AUTH_ENCRYPTION_KEY;
  if (!key || !/^[a-f0-9]{64}$/i.test(key)) {
    throw new AppError(503, "AUTH_UNAVAILABLE", "Authentication is temporarily unavailable.");
  }
  return Buffer.from(key, "hex");
}

export function seal(value: string, context: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  cipher.setAAD(Buffer.from(context));
  return Buffer.concat([iv, cipher.update(value, "utf8"), cipher.final(), cipher.getAuthTag()]).toString("base64url");
}

export function unseal(value: string, context: string) {
  const data = Buffer.from(value, "base64url");
  if (data.length < 28) throw new Error("Invalid authentication ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), data.subarray(0, 12));
  decipher.setAAD(Buffer.from(context));
  decipher.setAuthTag(data.subarray(-16));
  return Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString("utf8");
}
