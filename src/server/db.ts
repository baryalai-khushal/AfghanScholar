import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client";
import { AppError } from "./errors";

export function createDb(connectionString = process.env.DATABASE_URL) {
  if (!connectionString) throw new AppError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable.");
  const max = Number(process.env.DATABASE_POOL_SIZE ?? "8");
  if (!Number.isInteger(max) || max < 1 || max > 100) throw new Error("Invalid database pool size");
  const url = new URL(connectionString);
  const options = url.searchParams.get("options");
  url.searchParams.set("options", [options, "-c timezone=UTC"].filter(Boolean).join(" "));
  return new PrismaClient({
    adapter: new PrismaPg({ connectionString: url.href, max, connectionTimeoutMillis: 5000, idleTimeoutMillis: 30000,
      statement_timeout: 10000 }),
    errorFormat: "minimal",
  });
}

const globalDb = globalThis as typeof globalThis & { afghanScholarDb?: PrismaClient };
let processDb: PrismaClient | undefined;

export function getDb() {
  if (process.env.NODE_ENV === "development") return globalDb.afghanScholarDb ??= createDb();
  return processDb ??= createDb();
}

export type Database = PrismaClient;
