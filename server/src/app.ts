import cors from "cors";
import express from "express";
import { installBigIntJsonSerializer } from "./utils/bigint-json.js";
import { errorHandler } from "./middleware/error-handler.js";
import { gameRouter } from "./routes/game.js";

installBigIntJsonSerializer();

const app = express();

app.use(cors({ origin: process.env.CLIENT_ORIGIN?.split(",") ?? true }));
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "retail-simulator-server" });
});

app.use("/api/game", gameRouter);

app.use(errorHandler);

export { app };
export default app;
