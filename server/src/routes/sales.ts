import { Router } from "express";
import { createSale } from "../services/sale.service.js";
import { createSaleSchema, parseBody } from "../validators/schemas.js";

export const salesRouter = Router();

salesRouter.post("/", async (req, res, next) => {
  try {
    const body = parseBody(createSaleSchema, { ...req.body, idempotencyKey: req.header("Idempotency-Key") ?? req.body?.idempotencyKey });
    const result = await createSale(body);
    res.status(result.idempotent ? 200 : 201).json(result);
  } catch (e) { next(e); }
});
