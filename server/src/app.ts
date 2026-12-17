import cors from "cors";
import express from "express";
import { installBigIntJsonSerializer } from "./utils/bigint-json.js";
import { errorHandler } from "./middleware/error-handler.js";
import { gameRouter } from "./routes/game.js";
import { storesRouter } from "./routes/stores.js";
import { productsRouter } from "./routes/products.js";
import { purchasesRouter } from "./routes/purchases.js";
import { salesRouter } from "./routes/sales.js";
import { expensesRouter } from "./routes/expenses.js";
import { withdrawalsRouter } from "./routes/withdrawals.js";
import { operationsRouter } from "./routes/operations.js";
import { financeRouter } from "./routes/finance.js";
import { customersRouter } from "./routes/customers.js";
import { simulationRouter } from "./routes/simulation.js";
import { automationRouter } from "./routes/automation.js";
import { adaptationRouter } from "./routes/adaptation.js";
import { progressionRouter } from "./routes/progression.js";
import { listInventory } from "./services/inventory.service.js";
import { prisma } from "./db/prisma.js";
import { createHealthRouter } from "./routes/health.js";

installBigIntJsonSerializer();

const app = express();

app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") ?? true }));
app.use(express.json());

app.use("/api/health", createHealthRouter(async () => {
  await prisma.$queryRaw`SELECT 1`;
}));

app.use("/api/game", gameRouter);
app.use("/api/stores", storesRouter);
app.use("/api/products", productsRouter);
app.use("/api/purchases", purchasesRouter);
app.use("/api/sales", salesRouter);
app.use("/api/expenses", expensesRouter);
app.use("/api/withdrawals", withdrawalsRouter);
app.use("/api/operations", operationsRouter);
app.use("/api/finance", financeRouter);
app.use("/api/customers", customersRouter);
app.use("/api/simulation", simulationRouter);
app.use("/api/automation", automationRouter);
app.use("/api/adaptation", adaptationRouter);
app.use("/api/progression", progressionRouter);

// Convenience alias
app.get("/api/inventory", async (req, res, next) => {
  try {
    const storeId = String(req.query.storeId ?? "");
    const gameId = String(req.query.gameId ?? "");
    if (!storeId || !gameId) return res.status(400).json({ error: { code: "VALIDATION_ERROR", message: "gameId и storeId обязательны" } });
    const inventory = await listInventory(storeId, gameId);
    res.json({ inventory });
  } catch (e) { next(e); }
});

app.use(errorHandler);

export { app };
export default app;
