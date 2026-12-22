/**
 * Submissions Routes
 *
 * Dedicated endpoints for the Chrome Extension to log submissions from
 * LeetCode, GeeksforGeeks, and Codeforces, and query submission history.
 *
 * POST /api/submissions/log                — Log an accepted problem submission
 * GET  /api/submissions                    — List recent submissions for user
 * GET  /api/submissions/check/:platform/:slug — Check if a problem is logged
 */

import { Router } from "express";
import { query } from "../db.js";
import { curatedQuestions, findCuratedProblemId } from "../data/curatedProblems.js";

const router = Router();

// Ensure the table exists on first query
let tableInitialized = false;
async function ensureSubmissionsTable() {
  if (tableInitialized) return;
  const sql = `
    CREATE TABLE IF NOT EXISTS logged_submissions (
      id                  SERIAL PRIMARY KEY,
      user_id             INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      platform            VARCHAR(50) NOT NULL,
      problem_slug        VARCHAR(255) NOT NULL,
      title               VARCHAR(255),
      difficulty          VARCHAR(50),
      tags                JSONB DEFAULT '[]'::jsonb,
      runtime_ms          NUMERIC,
      runtime_percentile  NUMERIC,
      memory_mb           NUMERIC,
      memory_percentile   NUMERIC,
      submission_time     TIMESTAMPTZ DEFAULT NOW(),
      problem_url         TEXT,
      raw_payload         JSONB DEFAULT '{}'::jsonb,
      created_at          TIMESTAMPTZ DEFAULT NOW()
    );

    CREATE INDEX IF NOT EXISTS idx_logged_sub_user_id ON logged_submissions(user_id);
    CREATE INDEX IF NOT EXISTS idx_logged_sub_slug ON logged_submissions(user_id, platform, problem_slug);
  `;
  try {
    await query(sql);
    tableInitialized = true;
  } catch (err) {
    console.error("Failed to ensure logged_submissions table:", err.message);
  }
}

/**
 * Helper: get or create internal user ID from Firebase token payload
 */
async function getOrCreateUserId(firebaseUser) {
  const { uid, email, name, picture } = firebaseUser;

  // Try to find existing user
  const existing = await query(
    "SELECT id FROM users WHERE firebase_uid = $1",
    [uid]
  );
  if (existing.rows.length > 0) return existing.rows[0].id;

  // Create user record if not present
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
 * POST /api/submissions/log
 *
 * Body payload:
 * {
 *   platform: "leetcode" | "geeksforgeeks" | "codeforces",
 *   problemSlug: "two-sum",
 *   title: "Two Sum",
 *   difficulty: "Easy",
 *   tags: ["Array", "Hash Table"],
 *   runtimeMs: 52,
 *   runtimePercentile: 87.4,
 *   memoryMb: 16.2,
 *   memoryPercentile: 73.1,
 *   submissionTimestamp: "2026-11-30T10:45:00.000Z",
 *   url: "https://leetcode.com/problems/two-sum/"
 * }
 */
router.post("/log", async (req, res, next) => {
  try {
    await ensureSubmissionsTable();

    const userId = await getOrCreateUserId(req.user);
    const {
      platform,
      problemSlug,
      title,
      difficulty,
      tags = [],
      runtimeMs,
      runtimePercentile,
      memoryMb,
      memoryPercentile,
      submissionTimestamp,
      url,
    } = req.body;

    if (!platform || !problemSlug) {
      return res.status(400).json({ error: "platform and problemSlug are required" });
    }

    // Clean data
    const cleanPlatform = String(platform).toLowerCase().trim();
    const cleanSlug = String(problemSlug).toLowerCase().trim();
    const cleanDifficulty = difficulty ? String(difficulty).trim() : null;
    const cleanTags = Array.isArray(tags) ? tags : [];

    const numRuntimeMs = runtimeMs != null && !isNaN(runtimeMs) ? Number(runtimeMs) : null;
    const numRuntimePct = runtimePercentile != null && !isNaN(runtimePercentile) ? Number(runtimePercentile) : null;
    const numMemoryMb = memoryMb != null && !isNaN(memoryMb) ? Number(memoryMb) : null;
    const numMemoryPct = memoryPercentile != null && !isNaN(memoryPercentile) ? Number(memoryPercentile) : null;

    const subTime = submissionTimestamp ? new Date(submissionTimestamp) : new Date();

    // Insert logged submission
    const insertResult = await query(
      `INSERT INTO logged_submissions (
        user_id, platform, problem_slug, title, difficulty, tags,
        runtime_ms, runtime_percentile, memory_mb, memory_percentile,
        submission_time, problem_url, raw_payload
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
      RETURNING id, platform, problem_slug, title, difficulty, submission_time`,
      [
        userId,
        cleanPlatform,
        cleanSlug,
        title || cleanSlug,
        cleanDifficulty,
        JSON.stringify(cleanTags),
        numRuntimeMs,
        numRuntimePct,
        numMemoryMb,
        numMemoryPct,
        subTime,
        url || null,
        JSON.stringify(req.body),
      ]
    );

    const loggedRow = insertResult.rows[0];

    // Auto-mark as solved in curated user_progress if problem matches a tracker question
    const matchedProblemId = findCuratedProblemId({
      problemSlug: cleanSlug,
      title: title || cleanSlug,
      url: url || null,
    });

    let autoMarked = false;
    if (matchedProblemId) {
      await query(
        `INSERT INTO user_progress (user_id, problem_id)
         VALUES ($1, $2)
         ON CONFLICT (user_id, problem_id) DO NOTHING`,
        [userId, matchedProblemId]
      );
      autoMarked = true;
    }

    res.json({
      success: true,
      submissionId: loggedRow.id,
      platform: loggedRow.platform,
      problemSlug: loggedRow.problem_slug,
      title: loggedRow.title,
      difficulty: loggedRow.difficulty,
      runtimePercentile: numRuntimePct,
      memoryPercentile: numMemoryPct,
      matchedProblemId: matchedProblemId || null,
      autoMarked,
      message: autoMarked
        ? `Successfully logged and marked #${matchedProblemId} (${loggedRow.title}) as solved in DSA Tracker!`
        : `Successfully logged ${loggedRow.title || loggedRow.problem_slug} to DSA Tracker!`,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/submissions
 *
 * Query params: limit (default 20), offset (default 0)
 */
router.get("/", async (req, res, next) => {
  try {
    await ensureSubmissionsTable();
    const userId = await getOrCreateUserId(req.user);

    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 20, 1), 100);
    const offset = Math.max(parseInt(req.query.offset, 10) || 0, 0);

    const result = await query(
      `SELECT id, platform, problem_slug, title, difficulty, tags,
              runtime_ms, runtime_percentile, memory_mb, memory_percentile,
              submission_time, problem_url, created_at
       FROM logged_submissions
       WHERE user_id = $1
       ORDER BY submission_time DESC, id DESC
       LIMIT $2 OFFSET $3`,
      [userId, limit, offset]
    );

    const countResult = await query(
      "SELECT COUNT(*) as total FROM logged_submissions WHERE user_id = $1",
      [userId]
    );

    res.json({
      submissions: result.rows,
      total: parseInt(countResult.rows[0].total, 10),
      limit,
      offset,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/submissions/history
 * Returns comprehensive unified question history across LeetCode, GFG, and Codeforces,
 * combining logged extension submissions and curated user progress.
 */
router.get("/history", async (req, res, next) => {
  try {
    await ensureSubmissionsTable();
    const userId = await getOrCreateUserId(req.user);

    // 1. Get all logged submissions from extension
    const subResult = await query(
      `SELECT id, platform, problem_slug, title, difficulty, tags,
              runtime_ms, runtime_percentile, memory_mb, memory_percentile,
              submission_time, problem_url, created_at
       FROM logged_submissions
       WHERE user_id = $1
       ORDER BY submission_time DESC, id DESC`,
      [userId]
    );

    const loggedSlugs = new Set();
    const loggedTitles = new Set();
    const historyList = [];

    for (const row of subResult.rows) {
      const cleanSlug = (row.problem_slug || "").toLowerCase().trim();
      const cleanTitle = (row.title || "").toLowerCase().trim().replace(/^\d+\.\s*/, "");
      if (cleanSlug) loggedSlugs.add(cleanSlug);
      if (cleanTitle) loggedTitles.add(cleanTitle);

      let parsedTags = [];
      if (Array.isArray(row.tags)) {
        parsedTags = row.tags;
      } else if (typeof row.tags === "string") {
        try { parsedTags = JSON.parse(row.tags); } catch { parsedTags = []; }
      }

      historyList.push({
        id: `log-${row.id}`,
        numericId: row.id,
        platform: String(row.platform).toLowerCase(),
        problemSlug: row.problem_slug,
        title: row.title || row.problem_slug,
        difficulty: row.difficulty || "Medium",
        tags: Array.isArray(parsedTags) ? parsedTags : [],
        runtimeMs: row.runtime_ms != null ? Number(row.runtime_ms) : null,
        runtimePercentile: row.runtime_percentile != null ? Number(row.runtime_percentile) : null,
        memoryMb: row.memory_mb != null ? Number(row.memory_mb) : null,
        memoryPercentile: row.memory_percentile != null ? Number(row.memory_percentile) : null,
        submissionTime: row.submission_time || row.created_at,
        url: row.problem_url,
        source: "extension",
      });
    }

    // 2. Get user_progress items and merge if not already in logged submissions
    const progResult = await query(
      `SELECT problem_id, solved_at
       FROM user_progress
       WHERE user_id = $1
       ORDER BY solved_at DESC`,
      [userId]
    );

    const curatedMap = new Map();
    curatedQuestions.forEach((q) => curatedMap.set(q.id, q));

    for (const prog of progResult.rows) {
      const q = curatedMap.get(prog.problem_id);
      if (!q) continue;

      const slugMatch = q.link.match(/\/problems\/([^/]+)/);
      const qSlug = (slugMatch ? slugMatch[1] : "").toLowerCase().trim();
      const qTitle = q.title.toLowerCase().trim().replace(/^\d+\.\s*/, "");

      // Only add if not already captured by an extension submission log
      if (!loggedSlugs.has(qSlug) && !loggedTitles.has(qTitle)) {
        if (qSlug) loggedSlugs.add(qSlug);
        if (qTitle) loggedTitles.add(qTitle);
        const platform = q.platform === "LC" ? "leetcode" : q.platform === "GFG" ? "geeksforgeeks" : "codeforces";
        historyList.push({
          id: `prog-${q.id}`,
          numericId: q.id,
          platform,
          problemSlug: qSlug || `q-${q.id}`,
          title: q.title,
          difficulty: q.difficulty || "Medium",
          tags: [q.topic],
          runtimeMs: null,
          runtimePercentile: null,
          memoryMb: null,
          memoryPercentile: null,
          submissionTime: prog.solved_at || new Date().toISOString(),
          url: q.link,
          source: "tracker",
        });
      }
    }

    // 3. Also merge solved problems from external sheets (sheet_progress)
    try {
      const sheetProgResult = await query(
        `SELECT problem_key, title, platform, difficulty, topic, problem_url, solved_at
         FROM sheet_progress
         WHERE user_id = $1
         ORDER BY solved_at DESC`,
        [userId]
      );

      for (const sp of sheetProgResult.rows) {
        const spSlug = (sp.problem_key.includes(":") ? sp.problem_key.split(":")[1] : sp.problem_key).toLowerCase().trim();
        const spTitle = (sp.title || "").toLowerCase().trim().replace(/^\d+\.\s*/, "");
        if (!loggedSlugs.has(spSlug) && !loggedTitles.has(spTitle)) {
          if (spSlug) loggedSlugs.add(spSlug);
          if (spTitle) loggedTitles.add(spTitle);
          const pUpper = String(sp.platform || "LC").toUpperCase();
          const platform = pUpper === "CF" ? "codeforces" : pUpper === "GFG" ? "geeksforgeeks" : "leetcode";
          historyList.push({
            id: `sheet-${sp.problem_key}`,
            numericId: null,
            platform,
            problemSlug: spSlug,
            title: sp.title || spSlug,
            difficulty: sp.difficulty || "Medium",
            tags: sp.topic ? [sp.topic] : ["Sheet"],
            runtimeMs: null,
            runtimePercentile: null,
            memoryMb: null,
            memoryPercentile: null,
            submissionTime: sp.solved_at || new Date().toISOString(),
            url: sp.problem_url,
            source: "sheet",
          });
        }
      }
    } catch {
      // Non-fatal if sheet_progress table doesn't exist yet
    }

    // Sort all by submissionTime descending
    historyList.sort((a, b) => new Date(b.submissionTime) - new Date(a.submissionTime));

    // Calculate aggregated stats
    const stats = {
      total: historyList.length,
      byPlatform: {
        leetcode: historyList.filter((item) => item.platform === "leetcode").length,
        geeksforgeeks: historyList.filter((item) => item.platform === "geeksforgeeks").length,
        codeforces: historyList.filter((item) => item.platform === "codeforces").length,
      },
      byDifficulty: {
        Easy: historyList.filter((item) => (item.difficulty || "").toLowerCase() === "easy").length,
        Medium: historyList.filter((item) => (item.difficulty || "").toLowerCase() === "medium").length,
        Hard: historyList.filter((item) => (item.difficulty || "").toLowerCase() === "hard").length,
      },
      avgRuntimePercentile: null,
      avgMemoryPercentile: null,
    };

    const runtimePcts = historyList
      .map((item) => item.runtimePercentile)
      .filter((v) => v != null && !isNaN(v));
    if (runtimePcts.length > 0) {
      stats.avgRuntimePercentile = Math.round(
        runtimePcts.reduce((acc, v) => acc + v, 0) / runtimePcts.length
      );
    }

    const memoryPcts = historyList
      .map((item) => item.memoryPercentile)
      .filter((v) => v != null && !isNaN(v));
    if (memoryPcts.length > 0) {
      stats.avgMemoryPercentile = Math.round(
        memoryPcts.reduce((acc, v) => acc + v, 0) / memoryPcts.length
      );
    }

    res.json({
      success: true,
      history: historyList,
      stats,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/submissions/:id
 * Remove a specific submission entry
 */
router.delete("/:id", async (req, res, next) => {
  try {
    const userId = await getOrCreateUserId(req.user);
    const subId = parseInt(req.params.id, 10);
    if (!subId || isNaN(subId)) {
      return res.status(400).json({ error: "Invalid submission id" });
    }

    await query(
      "DELETE FROM logged_submissions WHERE id = $1 AND user_id = $2",
      [subId, userId]
    );

    res.json({ success: true, message: "Submission removed" });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/submissions/check/:platform/:slug
 * Checks if a specific problem was already logged by this user.
 */
router.get("/check/:platform/:slug", async (req, res, next) => {
  try {
    await ensureSubmissionsTable();
    const userId = await getOrCreateUserId(req.user);
    const { platform, slug } = req.params;

    const result = await query(
      `SELECT id, title, difficulty, submission_time, runtime_percentile, memory_percentile
       FROM logged_submissions
       WHERE user_id = $1 AND platform = $2 AND problem_slug = $3
       ORDER BY submission_time DESC
       LIMIT 1`,
      [userId, platform.toLowerCase(), slug.toLowerCase()]
    );

    if (result.rows.length === 0) {
      return res.json({ logged: false });
    }

    res.json({
      logged: true,
      lastSubmission: result.rows[0],
    });
  } catch (err) {
    next(err);
  }
});

export default router;
