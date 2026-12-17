import { Router } from "express";
import { getFinanceSummary } from "../services/finance.service.js";
import { getLedgerConsistencyReport } from "../services/ledger-reconciliation.service.js";

export const financeRouter = Router();

financeRouter.get("/", async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? "");
    if (!gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId обязателен" } });
    const summary = await getFinanceSummary(
      gameId,
      req.query.storeId ? String(req.query.storeId) : undefined,
      req.query.from ? String(req.query.from) : undefined,
      req.query.to ? String(req.query.to) : undefined,
    );
    res.json(summary);
  } catch (e) { next(e); }
});

financeRouter.get("/consistency", async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? "");
    if (!gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId обязателен" } });
    const report = await getLedgerConsistencyReport(
      gameId,
      req.query.storeId ? String(req.query.storeId) : undefined,
    );
    res.json(report);
  } catch (e) { next(e); }
});
