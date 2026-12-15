import { Router } from "express";
import { advanceDay, getCurrentGame, resetGame } from "../services/game.service.js";

export const gameRouter = Router();

gameRouter.get("/", async (_req, res, next) => {
  try {
    const game = await getCurrentGame();
    res.json({ game });
  } catch (e) {
    next(e);
  }
});

gameRouter.post("/reset", async (req, res, next) => {
  try {
    const gameId = typeof req.body?.gameId === "string" ? req.body.gameId : "";
    const name = typeof req.body?.name === "string" ? req.body.name : undefined;
    const game = await resetGame(gameId, name);
    res.status(200).json({ game, message: "Игра сброшена" });
  } catch (e) {
    next(e);
  }
});

gameRouter.post("/advance-day", async (req, res, next) => {
  try {
    const gameId = typeof req.body?.gameId === "string" ? req.body.gameId : "";
    const idempotencyKey = req.header("Idempotency-Key") ?? (typeof req.body?.idempotencyKey === "string" ? req.body.idempotencyKey : undefined);
    const result = await advanceDay(gameId, idempotencyKey);
    res.status(result.idempotent ? 200 : 201).json(result);
  } catch (e) {
    next(e);
  }
});
