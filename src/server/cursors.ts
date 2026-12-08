import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { AppError } from "./errors";
import { sha256 } from "./validation";

const lifetime = 6 * 60 * 60 * 1000;

function sign(value: string) {
  const secret = process.env.API_CURSOR_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) throw new Error("API_CURSOR_SECRET must contain at least 32 bytes");
  return createHmac("sha256", secret).update(value).digest();
}

export function encodeCursor(scope: unknown, position: unknown) {
  const payload = Buffer.from(JSON.stringify({
    scope: sha256(JSON.stringify(scope)), expiresAt: Date.now() + lifetime, position,
  })).toString("base64url");
  return payload + "." + sign(payload).toString("base64url");
}

export function decodeCursor<T extends z.ZodType>(cursor: string | undefined, scope: unknown, position: T): z.output<T> | undefined {
  if (!cursor) return undefined;
  const [payload, signature, extra] = cursor.split(".");
  const bad = () => new AppError(400, "INVALID_CURSOR", "The cursor is invalid or expired.");
  if (!payload || !signature || extra !== undefined || cursor.length > 1500 ||
      !/^[\w-]+$/.test(payload) || !/^[\w-]{43}$/.test(signature)) throw bad();
  const expected = sign(payload);
  const received = Buffer.from(signature, "base64url");
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) throw bad();
  let value: unknown;
  try { value = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")); }
  catch { throw bad(); }
  const result = z.object({ scope: z.string(), expiresAt: z.number(), position: z.unknown() }).safeParse(value);
  if (!result.success || result.data.scope !== sha256(JSON.stringify(scope)) || result.data.expiresAt < Date.now()) throw bad();
  const parsed = position.safeParse(result.data.position);
  if (!parsed.success) throw bad();
  return parsed.data;
}

export function paginate<T>(items: T[], limit: number, scope: unknown, cursor: (last: T) => unknown) {
  const data = items.slice(0, limit);
  return { data, meta: { nextCursor: items.length > limit ? encodeCursor(scope, cursor(data[data.length - 1])) : null } };
}
