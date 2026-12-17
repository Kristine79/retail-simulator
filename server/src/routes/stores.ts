import { Router } from "express";
import { listStores } from "../services/store.service.js";
import { listInventory } from "../services/inventory.service.js";

export const storesRouter = Router();

storesRouter.get("/", async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? "");
    if (!gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId обязателен" } });
    const stores = await listStores(gameId);
    res.json({ stores });
  } catch (e) { next(e); }
});

storesRouter.get("/:storeId/inventory", async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? "");
    if (!gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId обязателен" } });
    const inventory = await listInventory(req.params.storeId, gameId);
    res.json({ inventory });
  } catch (e) { next(e); }
});
