import express from "express";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { createHealthRouter } from "../src/routes/health.js";

function makeApp(pingDatabase: () => Promise<unknown>) {
  const app = express();
  app.use("/api/health", createHealthRouter(pingDatabase));
  return app;
}

describe("GET /api/health", () => {
  it("returns 200 and database: ok when ping succeeds", async () => {
    const app = makeApp(async () => [{ "?column?": 1 }]);

    const res = await request(app).get("/api/health");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ ok: true, service: "retail-simulator-server", database: "ok" });
  });

  it("returns 503 and database: unavailable when database ping fails", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const app = makeApp(async () => {
      throw new Error("database is unreachable");
    });

    const res = await request(app).get("/api/health");

    expect(res.status).toBe(503);
    expect(res.body).toEqual({ ok: false, service: "retail-simulator-server", database: "unavailable" });
    expect(spy).toHaveBeenCalledTimes(1);
    spy.mockRestore();
  });
});
