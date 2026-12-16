import { Router } from "express";
import { analyzeDemand, getDemandCoefficients, resetDemandCoefficients } from "../services/adaptation.service.js";
import { analyzeDemandSchema, parseBody, resetDemandSchema } from "../validators/schemas.js";

export const adaptationRouter = Router();

adaptationRouter.get("/", async (req, res, next) => {
  try {
    const storeId = String(req.query.storeId ?? "");
    if (!storeId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "storeId обязателен" } });
    const data = await getDemandCoefficients(storeId);
    res.json(data);
  } catch (e) { next(e); }
});

adaptationRouter.post("/analyze", async (req, res, next) => {
  try {
    const input = parseBody(analyzeDemandSchema, req.body);
    const result = await analyzeDemand(input);
    res.json({ result });
  } catch (e) { next(e); }
});

adaptationRouter.post("/reset", async (req, res, next) => {
  try {
    const input = parseBody(resetDemandSchema, req.body);
    const result = await resetDemandCoefficients(input);
    res.json(result);
  } catch (e) { next(e); }
});
