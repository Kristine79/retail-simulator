import { Router } from "express";
import { OperationType } from "@prisma/client";
import { getOperationById, listOperations } from "../services/operations.service.js";

const ALLOWED_TYPES = new Set(Object.values(OperationType));

export const operationsRouter = Router();

operationsRouter.get("/", async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? "");
    if (!gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId обязателен" } });
    const typeRaw = req.query.type ? String(req.query.type) : undefined;
    if (typeRaw && !ALLOWED_TYPES.has(typeRaw as OperationType)) {
      return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Некорректный type" } });
    }
    const type = typeRaw as OperationType | undefined;
    const rawGameDay = req.query.gameDay !== undefined && req.query.gameDay !== "" ? Number(req.query.gameDay) : undefined;
    const gameDay = rawGameDay !== undefined && Number.isInteger(rawGameDay) && rawGameDay >= 0 ? rawGameDay : undefined;
    const result = await listOperations(gameId, {
      storeId: req.query.storeId ? String(req.query.storeId) : undefined,
      type,
      productId: req.query.productId ? String(req.query.productId) : undefined,
      gameDay,
      from: req.query.from ? String(req.query.from) : undefined,
      to: req.query.to ? String(req.query.to) : undefined,
      q: req.query.q ? String(req.query.q) : undefined,
      page: req.query.page ? Number(req.query.page) : undefined,
      limit: req.query.limit ? Number(req.query.limit) : undefined,
    });
    res.json(result);
  } catch (e) { next(e); }
});

operationsRouter.get("/:id", async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? "");
    if (!gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId обязателен" } });
    const op = await getOperationById(gameId, req.params.id);
    res.json({ operation: op });
  } catch (e) { next(e); }
});
