/**
 * AI DSA Intelligence Routes
 *
 * GET  /api/intelligence         — Get latest computed topic proficiency + cached AI report
 * POST /api/intelligence/analyze — Re-fetch LC/GFG data, recompute scores, and run Gemini AI analysis
 */

import { Router } from "express";
import { query } from "../db.js";
import { buildUserIntelligenceSnapshot } from "../services/dsaIntelligence.js";
import { generateGeminiIntelligenceReport, getGeminiApiKey } from "../services/geminiAdvisor.js";
import { curatedQuestions } from "../data/curatedProblems.js";
import { fetchLeetCodeRecentAc } from "../services/platformFetcher.js";

function getSnapshotFingerprint(snap) {
  return JSON.stringify({
    lc: snap?.connectedProfiles?.leetcode || null,
    gfg: snap?.connectedProfiles?.gfg || null,
    curated: snap?.overview?.totalCuratedSolved || 0,
    sheet: snap?.overview?.totalExternalSheetSolved || 0,
    lcTotal: snap?.overview?.totalLcSolved || 0,
    gfgTotal: snap?.overview?.totalGfgSolved || 0,
  });
}

const router = Router();

let intelligenceTableEnsured = false;
async function ensureIntelligenceTable() {
  if (intelligenceTableEnsured) return;
  await query(`
    CREATE TABLE IF NOT EXISTS ai_intelligence_reports (
      id              SERIAL PRIMARY KEY,
      user_id         INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      snapshot_json   JSONB NOT NULL DEFAULT '{}'::jsonb,
      ai_report_json  JSONB NOT NULL DEFAULT '{}'::jsonb,
      ai_powered      BOOLEAN NOT NULL DEFAULT false,
      ai_model        VARCHAR(64),
      created_at      TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE INDEX IF NOT EXISTS idx_ai_intelligence_user_id ON ai_intelligence_reports(user_id);
  `);
  intelligenceTableEnsured = true;
}

async function getOrCreateUserId(firebaseUser) {
  const { uid, email, name, picture } = firebaseUser;
  const existing = await query("SELECT id FROM users WHERE firebase_uid = $1", [uid]);
  if (existing.rows.length > 0) return existing.rows[0].id;

  const inserted = await query(
    `INSERT INTO users (firebase_uid, display_name, email, photo_url)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (firebase_uid) DO UPDATE SET updated_at = NOW()
     RETURNING id`,
    [uid, name || email?.split("@")[0] || "User", email, picture]
  );
  return inserted.rows[0].id;
}

/**
 * GET /api/intelligence
 * Returns real live/cached topic metrics plus the latest saved AI report (or generates initial report).
 */
router.get("/", async (req, res, next) => {
  try {
    await ensureIntelligenceTable();
    const userId = await getOrCreateUserId(req.user);
    const refreshPlatforms = req.query.refresh === "true";
    const liveMetricsOnly = req.query.liveMetricsOnly === "true";

    const snapshot = await buildUserIntelligenceSnapshot(userId, { refreshPlatforms });

    // Check most recent saved AI report for this user
    const latestRes = await query(
      `SELECT snapshot_json, ai_report_json, ai_powered, ai_model, created_at
       FROM ai_intelligence_reports
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [userId]
    );

    let aiReport = null;
    let lastAnalyzedAt = null;

    const geminiConfigured = Boolean(getGeminiApiKey());
    const currentFingerprint = getSnapshotFingerprint(snapshot);

    if (liveMetricsOnly && latestRes.rows.length > 0) {
      const row = latestRes.rows[0];
      return res.json({
        success: true,
        geminiConfigured,
        lastAnalyzedAt: row.created_at,
        snapshot,
        aiReport: row.ai_report_json,
      });
    }

    let shouldRegenerate = latestRes.rows.length === 0;
    if (!shouldRegenerate) {
      const row = latestRes.rows[0];
      const cachedFingerprint = getSnapshotFingerprint(row.snapshot_json);
      const keyNewlyEnabled = !row.ai_powered && geminiConfigured;
      const snapshotChanged = cachedFingerprint !== currentFingerprint;
      shouldRegenerate = keyNewlyEnabled || snapshotChanged;
    }

    if (shouldRegenerate) {
      aiReport = await generateGeminiIntelligenceReport(snapshot);
      await query(
        `INSERT INTO ai_intelligence_reports (user_id, snapshot_json, ai_report_json, ai_powered, ai_model)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, JSON.stringify(snapshot), JSON.stringify(aiReport), aiReport.aiPowered, aiReport.aiModel]
      );
      lastAnalyzedAt = new Date().toISOString();
    } else {
      const row = latestRes.rows[0];
      aiReport = row.ai_report_json;
      lastAnalyzedAt = row.created_at;
    }

    res.json({
      success: true,
      geminiConfigured,
      lastAnalyzedAt,
      snapshot,
      aiReport,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/intelligence/analyze
 * Forces fresh LeetCode + GFG telemetry fetch, recomputes scores, and generates a fresh AI report.
 */
router.post("/analyze", async (req, res, next) => {
  try {
    await ensureIntelligenceTable();
    const userId = await getOrCreateUserId(req.user);

    const snapshot = await buildUserIntelligenceSnapshot(userId, { refreshPlatforms: true });
    const aiReport = await generateGeminiIntelligenceReport(snapshot);

    await query(
      `INSERT INTO ai_intelligence_reports (user_id, snapshot_json, ai_report_json, ai_powered, ai_model)
       VALUES ($1, $2, $3, $4, $5)`,
      [userId, JSON.stringify(snapshot), JSON.stringify(aiReport), aiReport.aiPowered, aiReport.aiModel]
    );

    const geminiConfigured = Boolean(getGeminiApiKey());

    res.json({
      success: true,
      geminiConfigured,
      lastAnalyzedAt: new Date().toISOString(),
      snapshot,
      aiReport,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/intelligence/verify-solve
 * Body: { problemId: number, forceManual?: boolean }
 * Verifies against LeetCode recentAcSubmissionList before marking solved when LeetCode is linked.
 */
router.post("/verify-solve", async (req, res, next) => {
  try {
    await ensureIntelligenceTable();
    const userId = await getOrCreateUserId(req.user);
    const problemId = Number(req.body?.problemId);
    const forceManual = Boolean(req.body?.forceManual);

    const problem = curatedQuestions.find((q) => q.id === problemId);
    if (!problem) {
      return res.status(404).json({ error: "Problem not found" });
    }

    const connRes = await query(
      "SELECT username FROM platform_connections WHERE user_id = $1 AND platform = 'leetcode'",
      [userId]
    );
    const lcUsername = connRes.rows[0]?.username || null;

    let verified = false;
    if (problem.platform === "LC" && lcUsername) {
      const slugMatch = problem.link.match(/\/problems\/([^/]+)/i);
      const targetSlug = (slugMatch?.[1] || "").toLowerCase();
      const recentAc = await fetchLeetCodeRecentAc(lcUsername, 20);
      verified = recentAc.some(
        (ac) =>
          (ac.titleSlug || "").toLowerCase() === targetSlug ||
          (ac.title || "").toLowerCase().trim() === problem.title.toLowerCase().trim()
      );

      if (!verified && !forceManual) {
        return res.json({
          success: true,
          marked: false,
          verified: false,
          lcUsername,
          problem,
          message: `"${problem.title}" was not found in your recent Accepted submissions on LeetCode (@${lcUsername}). Solve it on LeetCode first, or mark manually if you solved it earlier.`,
        });
      }
    }

    await query(
      `INSERT INTO user_progress (user_id, problem_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, problem_id) DO NOTHING`,
      [userId, problemId]
    );

    const snapshot = await buildUserIntelligenceSnapshot(userId, { refreshPlatforms: false });
    const latestRes = await query(
      `SELECT ai_report_json, created_at
       FROM ai_intelligence_reports
       WHERE user_id = $1
       ORDER BY created_at DESC, id DESC
       LIMIT 1`,
      [userId]
    );

    res.json({
      success: true,
      marked: true,
      verified,
      problem,
      snapshot,
      aiReport: latestRes.rows[0]?.ai_report_json || null,
      lastAnalyzedAt: latestRes.rows[0]?.created_at || null,
    });
  } catch (err) {
    next(err);
  }
});

export default router;
