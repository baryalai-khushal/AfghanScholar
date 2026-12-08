import { setTimeout as sleep } from "node:timers/promises";
import { AppError } from "../errors";
import type { ProviderResult } from "./types";

type Cache = { data: unknown; expires: number; staleUntil: number };
const maxBytes = 4 * 1024 * 1024;
const unavailable = () => new AppError(503, "PROVIDER_UNAVAILABLE", "The provider is temporarily unavailable.");
const limited = () => new AppError(429, "PROVIDER_RATE_LIMIT", "The provider is rate limited. Try again later.");

async function json(response: Response) {
  const reader = response.body?.getReader();
  if (!reader) throw unavailable();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      size += chunk.value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw unavailable(); }
      chunks.push(chunk.value);
    }
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(Buffer.concat(chunks))) as unknown;
  } finally { reader.releaseLock(); }
}

function retryAfter(headers: Headers) {
  const value = headers.get("retry-after");
  if (!value) return undefined;
  const ms = /^\d+$/.test(value) ? Number(value) * 1000 : Date.parse(value) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : undefined;
}

export class ProviderTransport {
  private readonly cache = new Map<string, Cache>();
  private readonly pending = new Map<string, Promise<ProviderResult<unknown>>>();
  private tail = Promise.resolve();
  private next = 0;
  private blockedUntil = 0;

  constructor(private readonly fetcher: typeof fetch = fetch, private readonly interval = 1100,
    private readonly ttl = 5 * 60_000, private readonly staleTtl = 30 * 60_000) {}

  async request<T>(url: URL, map: (value: unknown) => T, init: RequestInit = {}): Promise<ProviderResult<T>> {
    const key = [init.method ?? "GET", url.href, init.body ?? ""].join("\n");
    const cached = this.cache.get(key);
    if (cached && cached.expires > Date.now()) return { data: cached.data as T, stale: false };
    const existing = this.pending.get(key);
    if (existing) return existing as Promise<ProviderResult<T>>;
    const fallback = () => cached && cached.staleUntil > Date.now() ? { data: cached.data as T, stale: true } : undefined;
    if (this.pending.size >= 8 || Date.now() < this.blockedUntil) {
      const old = fallback();
      if (old) return old;
      throw limited();
    }
    const task = this.tail.then(async () => {
      try {
        if (Date.now() < this.blockedUntil) throw limited();
        for (let attempt = 0; attempt < 2; attempt++) {
          await sleep(Math.max(0, this.next - Date.now()));
          this.next = Date.now() + this.interval;
          let response: Response | undefined;
          try {
            response = await this.fetcher(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4500) });
          } catch { /* Retry a bounded number of network failures. */ }
          if (response?.ok) {
            let data: T;
            try { data = map(await json(response)); }
            catch { throw unavailable(); }
            if (this.cache.size >= 150) this.cache.delete(this.cache.keys().next().value!);
            this.cache.set(key, { data, expires: Date.now() + this.ttl, staleUntil: Date.now() + this.staleTtl });
            return { data, stale: false };
          }
          await response?.body?.cancel().catch(() => undefined);
          if (response?.status === 404) throw new AppError(404, "PROVIDER_NOT_FOUND", "The provider did not find this record.");
          if (response?.status === 429 || (response?.status === 503 && response.headers.has("Retry-After"))) {
            const delay = Math.max(this.interval, retryAfter(response.headers) ?? 1500);
            this.blockedUntil = Date.now() + delay;
            if (attempt === 0 && delay <= 1500) { await sleep(delay); continue; }
            throw limited();
          }
          if (response && response.status < 500) throw new AppError(502, "PROVIDER_REJECTED", "The provider rejected the request.");
          if (!attempt) await sleep(200);
        }
        throw unavailable();
      } catch (error) {
        if (error instanceof AppError && [429, 503].includes(error.status)) {
          const old = fallback();
          if (old) return old;
        }
        throw error;
      }
    });
    this.pending.set(key, task);
    this.tail = task.then(() => undefined, () => undefined);
    try { return await task; }
    finally { this.pending.delete(key); }
  }
}
