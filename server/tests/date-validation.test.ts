import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { AppError, errorHandler } from "../src/middleware/error-handler.js";
import { financeRouter } from "../src/routes/finance.js";
import { operationsRouter } from "../src/routes/operations.js";
import { parseDateRange } from "../src/validators/schemas.js";

describe("parseDateRange", () => {
  it("returns empty range when bounds are absent or blank", () => {
    expect(parseDateRange({})).toEqual({});
    expect(parseDateRange({ from: "", to: "   " })).toEqual({});
  });

  it("parses valid ISO date and datetime bounds including leap day", () => {
    const range = parseDateRange({ from: "2026-12-17", to: "2026-12-17T23:59:59.000Z" });
    expect(range.from).toBeInstanceOf(Date);
    expect(range.to).toBeInstanceOf(Date);
    expect(range.from?.toISOString()).toBe("2026-12-17T00:00:00.000Z");
    expect(range.to?.toISOString()).toBe("2026-12-17T23:59:59.000Z");
    expect(parseDateRange({ from: "2024-02-29" }).from?.toISOString()).toBe("2024-02-29T00:00:00.000Z");
  });

  it.each([
    "not-a-date",
    "2026-13-45",
    "2026-02-30",
    "2026-02-29",
    "2026-04-31",
    "17.12.2026",
    "2026-12-17T99:00:00Z",
    "2026-12-17T10:00:00+99:00",
  ])(
    "throws 400 VALIDATION_ERROR for invalid date %s in from/to",
    (invalid) => {
      for (const field of ["from", "to"] as const) {
        let error: unknown;
        try {
          parseDateRange({ [field]: invalid });
        } catch (err) {
          error = err;
        }
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).status).toBe(400);
        expect((error as AppError).code).toBe("VALIDATION_ERROR");
      }
    },
  );
});

describe("date query validation in routes", () => {
  function makeApp() {
    const app = express();
    app.use("/api/operations", operationsRouter);
    app.use("/api/finance", financeRouter);
    app.use(errorHandler);
    return app;
  }

  it.each([
    "/api/operations?gameId=test-game&from=not-a-date",
    "/api/operations?gameId=test-game&to=2026-13-45",
    "/api/finance?gameId=test-game&from=not-a-date",
    "/api/finance?gameId=test-game&to=2026-13-45",
  ])("returns 400 VALIDATION_ERROR for %s", async (url) => {
    const res = await request(makeApp()).get(url);

    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe("VALIDATION_ERROR");
  });
});
