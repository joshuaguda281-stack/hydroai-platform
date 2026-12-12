import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import cookieParser from "cookie-parser";
import express from "express";
import { registerRoutes } from "./server/routes.js";
import { createStore } from "./server/store.js";
import { connectionStringFromEnv, initPostgresStore } from "./server/postgres.js";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT || 3000);
const HOST = "0.0.0.0";

app.set("trust proxy", true);

const configuredOrigins = (process.env.HYDROAI_CORS_ORIGINS || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (
    origin &&
    (configuredOrigins.length === 0 || configuredOrigins.includes(origin))
  ) {
    res.setHeader("Access-Control-Allow-Origin", origin);
    res.setHeader("Vary", "Origin");
    res.setHeader("Access-Control-Allow-Credentials", "true");
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET,POST,PATCH,PUT,DELETE,OPTIONS"
    );
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Content-Type, Authorization, X-Evidence-API-Key"
    );
  }
  if (req.method === "OPTIONS") {
    return res.sendStatus(204);
  }
  return next();
});

app.use(express.json({ limit: "2mb" }));
app.use(cookieParser());

async function resolveStore() {
  const connectionString = connectionStringFromEnv();
  if (connectionString) {
    try {
      const store = await initPostgresStore(connectionString);
      console.log(`HydroAI store: Postgres (${store.mode})`);
      return store;
    } catch (err) {
      console.error(
        `Postgres store init failed (${err.message}). Falling back to the in-memory store; data will not persist.`
      );
    }
  } else {
    console.warn(
      "DATABASE_URL is not set; running with the in-memory store. Start the Postgres service (docker compose up -d db) to persist data."
    );
  }
  return createStore();
}

async function main() {
  const store = await resolveStore();
  registerRoutes(app, store);

  const FRONTEND_DIST_DIR = path.join(__dirname, "frontend", "dist");

  if (fs.existsSync(FRONTEND_DIST_DIR)) {
    app.use(express.static(FRONTEND_DIST_DIR));
    app.get("*", (_req, res) => {
      const indexPath = path.join(FRONTEND_DIST_DIR, "index.html");
      if (fs.existsSync(indexPath)) {
        return res.sendFile(indexPath);
      }
      return res.status(404).json({ detail: "Frontend build not found." });
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`HydroAI server listening on http://${HOST}:${PORT}`);
  });
}

main().catch((err) => {
  console.error(`Fatal startup error: ${err.stack || err.message}`);
  process.exit(1);
});
