import type { Express, RequestHandler } from "express";
import { role } from "./auth.ts";
import type { Database } from "./db/database.ts";
import {
  leaderboard,
  myPredictions,
  predict,
  predictionSchema,
} from "./db/predictions.ts";

export function registerPredictions(
  app: Express,
  pool: Database,
  authenticate: RequestHandler,
) {
  const path = "/api/matches/:id/predictions";
  app.post(path, authenticate, role("fan"), async (req, res) => {
    if (req.params.id !== "demo") {
      res.status(404).json({ error: "Unknown match." });
      return;
    }
    const input = predictionSchema.safeParse(req.body);
    if (!input.success) {
      res.status(400).json({ error: "Invalid innings, over or runs bucket." });
      return;
    }
    const result = await predict(
      pool,
      req.params.id,
      res.locals.user.id,
      input.data,
      req.get("X-Game-Id"),
    );
    if (result.status === 201)
      res.status(201).json({ prediction: result.prediction });
    else res.status(result.status).json({ error: result.error });
  });
  app.get(path, authenticate, role("fan"), async (req, res) => {
    if (req.params.id !== "demo") {
      res.status(404).json({ error: "Unknown match." });
      return;
    }
    res.json({
      predictions: await myPredictions(pool, req.params.id, res.locals.user.id),
    });
  });
  app.get("/api/matches/:id/leaderboard", async (req, res) => {
    const board = await leaderboard(pool, req.params.id);
    if (!board) {
      res.status(404).json({ error: "Unknown match." });
      return;
    }
    res.json(board);
  });
}
