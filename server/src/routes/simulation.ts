import { Router } from "express";
import { simulateDays } from "../services/simulation.service.js";
import { parseBody, simulateSchema } from "../validators/schemas.js";

export const simulationRouter = Router();

simulationRouter.post("/run", async (req, res, next) => {
  try {
    const body = parseBody(simulateSchema, {
      ...req.body,
      idempotencyKey: req.header("Idempotency-Key") ?? req.body?.idempotencyKey,
    });
    const result = await simulateDays({
      gameId: body.gameId,
      storeId: body.storeId,
      days: body.days,
      customersPerDay: body.customersPerDay,
      seed: body.seed,
      idempotencyKey: body.idempotencyKey,
    });
    res.status(result.idempotent ? 200 : 201).json({ result });
  } catch (e) {
    next(e);
  }
});
