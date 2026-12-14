import { Router } from "express";
import { createExpense } from "../services/expense.service.js";
import { createExpenseSchema, parseBody } from "../validators/schemas.js";

export const expensesRouter = Router();

expensesRouter.post("/", async (req, res, next) => {
  try {
    const body = parseBody(createExpenseSchema, { ...req.body, idempotencyKey: req.header("Idempotency-Key") ?? req.body?.idempotencyKey });
    const result = await createExpense(body);
    res.status(result.idempotent ? 200 : 201).json(result);
  } catch (e) { next(e); }
});
