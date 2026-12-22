/**
 * DSA Tracker Backend — Express Server Entry Point
 */

import dotenv from "dotenv";
import { fileURLToPath } from "url";
import { dirname, join } from "path";

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

dotenv.config({ path: join(__dirname, "../.env") });

import express from "express";
import cors from "cors";
import helmet from "helmet";
import morgan from "morgan";

import { requireAuth } from "./middleware/auth.js";
import authRoutes from "./routes/auth.routes.js";
import progressRoutes from "./routes/progress.routes.js";
import platformsRoutes from "./routes/platforms.routes.js";
import proxyRoutes from "./routes/proxy.routes.js";
import submissionsRoutes from "./routes/submissions.routes.js";
import sheetsRoutes from "./routes/sheets.routes.js";
import intelligenceRoutes from "./routes/intelligence.routes.js";

const app = express();
const PORT = process.env.PORT || 3001;

// ─── Middleware ─────────────────────────────────────────────────────────

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
}));

// Allow frontend origins
app.use(cors({
  origin: (origin, callback) => {
    if (!origin) return callback(null, true);
    if (origin.includes("localhost")) {
      return callback(null, true);
    }
    // Allow any other origin during development
    return callback(null, true);
  },
  credentials: true,
}));
app.use(morgan("dev"));
app.use(express.json({ limit: "2mb" }));

// ─── Health Check (no auth required) ────────────────────────────────────

app.get("/api/health", (req, res) => {
  res.json({ status: "ok", timestamp: new Date().toISOString() });
});

// ─── Proxy Routes (no auth — these are used by connected profile features) ──

app.use("/api/proxy", proxyRoutes);

// ─── Authenticated Routes ───────────────────────────────────────────────

app.use("/api/auth", requireAuth, authRoutes);
app.use("/api/progress", requireAuth, progressRoutes);
app.use("/api/platforms", requireAuth, platformsRoutes);
app.use("/api/submissions", requireAuth, submissionsRoutes);
app.use("/api/sheets", requireAuth, sheetsRoutes);
app.use("/api/intelligence", requireAuth, intelligenceRoutes);

// ─── Global Error Handler ───────────────────────────────────────────────

app.use((err, req, res, _next) => {
  console.error("❌ Server error:", err.stack || err.message);
  res.status(err.status || 500).json({
    error: process.env.NODE_ENV === "production"
      ? "Internal server error"
      : err.message,
  });
});

// ─── Start Server ───────────────────────────────────────────────────────

app.listen(PORT, () => {
  console.log(`\n🚀 DSA Tracker Backend running on http://localhost:${PORT}`);
  console.log(`   Health check: http://localhost:${PORT}/api/health\n`);
});
