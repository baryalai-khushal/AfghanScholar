import { Prisma } from "../generated/prisma/client";

export class AppError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields?: string[]) {
    super(message);
  }
}

export const missing = () => new AppError(404, "NOT_FOUND", "The resource was not found.");
export const conflict = () => new AppError(409, "RECORD_CONFLICT", "This record conflicts with existing data.");
export const denied = () => new AppError(403, "FORBIDDEN", "Permission is required for this operation.");
export const invalid = (message: string, fields?: string[]) => new AppError(422, "INVALID_INPUT", message, fields);

export function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export function publicError(error: unknown) {
  if (error instanceof AppError) return error;
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === "P2025") return missing();
    if (["P2002", "P2003", "P2004", "P2014", "P2034"].includes(error.code)) return conflict();
    if (["P1000", "P1001", "P1002", "P1017", "P2024", "P2037"].includes(error.code)) {
      return new AppError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable.");
    }
  }
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return new AppError(503, "DATABASE_UNAVAILABLE", "The service is temporarily unavailable.");
  }
  return new AppError(500, "INTERNAL_ERROR", "An unexpected error occurred.");
}
