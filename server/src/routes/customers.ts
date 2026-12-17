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

async function handleNext(req: any, res: any, next: any) {
  try {
    const source = req.method === "GET" ? req.query : req.body;
    const storeId = String(source?.storeId ?? "");
    const gameId = String(source?.gameId ?? "");
    if (!storeId || !gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId и storeId обязательны" } });
    const visit = await getNextCustomerVisit(storeId, gameId);
    res.json({ visit });
  } catch (e) { next(e); }
}

customersRouter.get("/next", handleNext);
customersRouter.post("/next", handleNext);
