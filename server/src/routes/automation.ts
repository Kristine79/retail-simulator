import { Router } from "express";
import { getAutomationSettings, listAutomationLogs, listAutomationRules, runAutomationAfterSale, setAutomationRuleEnabled, upsertAutomationRule, upsertAutomationSettings } from "../services/automation.service.js";
import { parseBody, setAutomationRuleEnabledSchema, upsertAutomationRuleSchema } from "../validators/schemas.js";
import { z } from "zod";

export const automationRouter = Router();

const listLogsQuerySchema = z.object({
  storeId: z.string().min(1),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

const checkSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
  productId: z.string().min(1),
  triggerOperationId: z.string().min(1),
});

const settingsQuerySchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
});

const upsertSettingsSchema = z.object({
  gameId: z.string().min(1),
  storeId: z.string().min(1),
  enabled: z.boolean().optional(),
  reserveBalanceKopecks: z.string().regex(/^\d+$/).optional(),
});

automationRouter.get("/rules", async (req, res, next) => {
  try {
    const storeId = String(req.query.storeId ?? "");
    const gameId = String(req.query.gameId ?? "");
    if (!storeId || !gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId и storeId обязательны" } });
    const rules = await listAutomationRules(storeId, gameId);
    res.json({ rules });
  } catch (e) { next(e); }
});

automationRouter.put("/rules", async (req, res, next) => {
  try {
    const input = parseBody(upsertAutomationRuleSchema, req.body);
    const rule = await upsertAutomationRule(input);
    res.json({ rule });
  } catch (e) { next(e); }
});

automationRouter.patch("/rules/:ruleId/enabled", async (req, res, next) => {
  try {
    const input = parseBody(setAutomationRuleEnabledSchema.extend({
      gameId: z.string().min(1),
      storeId: z.string().min(1),
    }), req.body);
    const rule = await setAutomationRuleEnabled(String(req.params.ruleId), input.isEnabled, input.gameId, input.storeId);
    res.json({ rule });
  } catch (e) { next(e); }
});

automationRouter.get("/logs", async (req, res, next) => {
  try {
    const parsed = listLogsQuerySchema.extend({ gameId: z.string().min(1) }).safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Неверные параметры запроса", details: parsed.error.flatten() } });
    const logs = await listAutomationLogs(parsed.data.storeId, parsed.data.gameId, parsed.data.limit);
    res.json({ logs });
  } catch (e) { next(e); }
});

automationRouter.post("/check", async (req, res, next) => {
  try {
    const input = parseBody(checkSchema, req.body);
    const result = await runAutomationAfterSale(input);
    res.json({ result });
  } catch (e) { next(e); }
});

automationRouter.get("/settings", async (req, res, next) => {
  try {
    const parsed = settingsQuerySchema.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "Неверные параметры запроса", details: parsed.error.flatten() } });
    const settings = await getAutomationSettings(parsed.data.storeId, parsed.data.gameId);
    res.json({ settings });
  } catch (e) { next(e); }
});

automationRouter.put("/settings", async (req, res, next) => {
  try {
    const input = parseBody(upsertSettingsSchema, req.body);
    const settings = await upsertAutomationSettings(input);
    res.json({ settings });
  } catch (e) { next(e); }
});
