import { describe, expect, it, vi } from "vitest";
import { Prisma } from "@prisma/client";
import { AppError, errorHandler } from "../src/middleware/error-handler.js";

function mockRes() {
  const res: any = {};
  res.status = vi.fn().mockReturnValue(res);
  res.json = vi.fn().mockReturnValue(res);
  return res;
}

describe("errorHandler", () => {
  it("maps Prisma P2034 to 409 TRANSACTION_CONFLICT with retry message", () => {
    const err = new Prisma.PrismaClientKnownRequestError(
      "Transaction failed due to a write conflict or a deadlock. Please retry your transaction",
      { code: "P2034", clientVersion: "test" } as any,
    );
    const res = mockRes();

    errorHandler(err, {} as any, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: "TRANSACTION_CONFLICT",
        message: "Временный конфликт при выполнении операции. Повторите запрос с тем же Idempotency-Key",
      },
    });
  });

  it("keeps AppError mapping unchanged", () => {
    const err = new AppError(400, "VALIDATION_ERROR", "bad input", { field: "x" });
    const res = mockRes();

    errorHandler(err, {} as any, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.json).toHaveBeenCalledWith({
      error: { code: "VALIDATION_ERROR", message: "bad input", details: { field: "x" } },
    });
  });

  it("keeps unknown errors as 500 INTERNAL_ERROR", () => {
    const err = new Error("boom");
    const res = mockRes();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});

    errorHandler(err, {} as any, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: { code: "INTERNAL_ERROR", message: "Внутренняя ошибка сервера" },
    });
    spy.mockRestore();
  });
});
