import type { NextFunction, Request, Response } from "express";
import { Prisma } from "@prisma/client";

export class AppError extends Error {
  status: number;
  code: string;
  details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    return res.status(err.status).json({
      error: { code: err.code, message: err.message, details: err.details },
    });
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2034") {
    return res.status(409).json({
      error: {
        code: "TRANSACTION_CONFLICT",
        message: "Временный конфликт при выполнении операции. Повторите запрос с тем же Idempotency-Key",
      },
    });
  }

  console.error(err);
  return res.status(500).json({
    error: { code: "INTERNAL_ERROR", message: "Внутренняя ошибка сервера" },
  });
}
