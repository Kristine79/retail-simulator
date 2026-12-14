import { Router } from "express";
import { createPurchase } from "../services/purchase.service.js";
import { createPurchaseSchema, parseBody } from "../validators/schemas.js";

export const purchasesRouter = Router();

purchasesRouter.post("/", async (req, res, next) => {
  try {
    const body = parseBody(createPurchaseSchema, { ...req.body, idempotencyKey: req.header("Idempotency-Key") ?? req.body?.idempotencyKey });
    const result = await createPurchase(body);
    res.status(result.idempotent ? 200 : 201).json(result);
  } catch (e) { next(e); }
});
