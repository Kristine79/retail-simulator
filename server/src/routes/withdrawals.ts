import { Router } from "express";
import { createWithdrawal } from "../services/withdrawal.service.js";
import { createWithdrawalSchema, parseBody } from "../validators/schemas.js";

export const withdrawalsRouter = Router();

withdrawalsRouter.post("/", async (req, res, next) => {
  try {
    const body = parseBody(createWithdrawalSchema, { ...req.body, idempotencyKey: req.header("Idempotency-Key") ?? req.body?.idempotencyKey });
    const result = await createWithdrawal(body);
    res.status(result.idempotent ? 200 : 201).json(result);
  } catch (e) { next(e); }
});
