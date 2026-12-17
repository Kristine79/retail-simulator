import express from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";

const getNextCustomerVisitMock = vi.fn();
const listVisitsMock = vi.fn();

vi.mock("../src/services/customer.service.js", () => ({
  getNextCustomerVisit: (...args: unknown[]) => getNextCustomerVisitMock(...args),
  listVisits: (...args: unknown[]) => listVisitsMock(...args),
}));

import { customersRouter } from "../src/routes/customers.js";
import { errorHandler } from "../src/middleware/error-handler.js";

function makeApp() {
  const app = express();
  app.use(express.json());
  app.use("/api/customers", customersRouter);
  app.use(errorHandler);
  return app;
}

describe("customers routes", () => {
  beforeEach(() => {
    getNextCustomerVisitMock.mockReset();
    listVisitsMock.mockReset();
  });

  it("POST /api/customers/next returns 400 when storeId/gameId missing", async () => {
    const res = await request(makeApp()).post("/api/customers/next").send({ gameId: "g1" });
    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe("VALIDATION_ERROR");
    expect(getNextCustomerVisitMock).not.toHaveBeenCalled();
  });

  it("GET /api/customers/next supports query params (diagnostic alias)", async () => {
    getNextCustomerVisitMock.mockResolvedValue({ id: "v1" });
    const res = await request(makeApp()).get("/api/customers/next?storeId=s1&gameId=g1");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ visit: { id: "v1" } });
    expect(getNextCustomerVisitMock).toHaveBeenCalledWith("s1", "g1");
  });

  it("POST /api/customers/next returns visit when params are valid", async () => {
    getNextCustomerVisitMock.mockResolvedValue({ id: "v2" });
    const res = await request(makeApp()).post("/api/customers/next").send({ storeId: "s1", gameId: "g1" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ visit: { id: "v2" } });
  });

  it("GET /api/customers/visits returns 400 when params missing", async () => {
    const res = await request(makeApp()).get("/api/customers/visits?storeId=s1");
    expect(res.status).toBe(400);
    expect(res.body.error?.code).toBe("VALIDATION_ERROR");
  });
});
