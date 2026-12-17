import { Router } from "express";

export type DatabasePing = () => Promise<unknown>;

export function createHealthRouter(pingDatabase: DatabasePing) {
  const router = Router();

  router.get("/", async (_req, res) => {
    try {
      await pingDatabase();
      res.json({ ok: true, service: "retail-simulator-server", database: "ok" });
    } catch (err) {
      console.error("[health] database check failed", err instanceof Error ? err.message : String(err));
      res.status(503).json({ ok: false, service: "retail-simulator-server", database: "unavailable" });
    }
  });

  return router;
}
