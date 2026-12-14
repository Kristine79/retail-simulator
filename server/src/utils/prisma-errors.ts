import { Prisma } from "@prisma/client";
import { AppError } from "../middleware/error-handler.js";

export function isIdempotencyConflict(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError)) return false;
  if (err.code === "P2002") {
    const target = (err.meta as any)?.target;
    return Array.isArray(target) && target.includes("idempotencyKey");
  }
  // Serializable conflict - caller should re-read by idempotency key
  if (err.code === "P2034") return true;
  return false;
}

export function asValidationError(message: string, details?: unknown) {
  return new AppError(400, "VALIDATION_ERROR", message, details);
}
