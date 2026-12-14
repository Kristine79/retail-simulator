import { Router } from "express";
import { getCurrentGame, resetGame } from "../services/game.service.js";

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
    const name = typeof req.body?.name === "string" ? req.body.name : undefined;
    const game = await resetGame(name);
    res.status(201).json({ game, message: "Новая игра создана" });
  } catch (e) {
    next(e);
  }
});
