import { Router } from "express";
import { getProgressionStatus, openBranch, upgradeStage } from "../services/progression.service.js";
import { openBranchSchema, parseBody, upgradeStageSchema } from "../validators/schemas.js";

export const progressionRouter = Router();

progressionRouter.get("/status", async (req, res, next) => {
  try {
    const gameId = String(req.query.gameId ?? "");
    if (!gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId обязателен" } });
    const status = await getProgressionStatus(gameId);
    res.json({ status });
  } catch (e) { next(e); }
});

progressionRouter.post("/upgrade", async (req, res, next) => {
  try {
    const input = parseBody(upgradeStageSchema, req.body);
    const result = await upgradeStage(input.gameId);
    res.json(result);
  } catch (e) { next(e); }
});

progressionRouter.post("/open-branch", async (req, res, next) => {
  try {
    const input = parseBody(openBranchSchema, {
      ...req.body,
      idempotencyKey: req.header("Idempotency-Key") ?? req.body?.idempotencyKey,
    });
    const result = await openBranch(input);
    res.status(result.idempotent ? 200 : 201).json(result);
  } catch (e) { next(e); }
});
