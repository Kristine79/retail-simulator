import { Router } from "express";
import { getNextCustomerVisit, listVisits } from "../services/customer.service.js";

export const customersRouter = Router();

customersRouter.get("/visits", async (req, res, next) => {
  try {
    const storeId = String(req.query.storeId ?? "");
    const gameId = String(req.query.gameId ?? "");
    if (!storeId || !gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId и storeId обязательны" } });
    const visits = await listVisits(storeId, gameId, req.query.limit ? Number(req.query.limit) : 20);
    res.json({ visits });
  } catch (e) { next(e); }
});

customersRouter.post("/next", async (req, res, next) => {
  try {
    const storeId = String(req.body?.storeId ?? "");
    const gameId = String(req.body?.gameId ?? "");
    if (!storeId || !gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId и storeId обязательны" } });
    const visit = await getNextCustomerVisit(storeId, gameId);
    res.json({ visit });
  } catch (e) { next(e); }
});
