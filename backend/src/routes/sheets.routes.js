/**
 * Practice Sheets Routes
 *
 * GET    /api/sheets/catalog            — Built-in platform sheets + user's imported sheets + solved keys
 * GET    /api/sheets/progress/all       — All solved canonical problem keys for user
 * POST   /api/sheets/progress/toggle    — Toggle solved status for an external sheet problem
 * POST   /api/sheets/import             — Import external sheet (LeetCode study plan, Codeforces ladder, JSON URL, or links)
 * DELETE /api/sheets/custom/:sheetId    — Delete user's custom imported sheet
 * GET    /api/sheets/:sheetId           — Get normalized problems for a sheet
 */

import { Router } from "express";
import { query } from "../db.js";
import {
  BUILTIN_SHEETS_CATALOG,
  getSheetProblems,
  fetchLeetCodeStudyPlan,
  fetchCodeforcesLadder,
  normalizeExternalProblem,
} from "../services/sheetFetcher.js";
import { findCuratedProblemId } from "../data/curatedProblems.js";
import {
  syncPlatformSolvedToSheets,
  computePerSheetCounts,
  syncAllLeetCodeSolved,
} from "../services/sheetSync.js";

const router = Router();

let tablesEnsured = false;
async function ensureSheetTables() {
  if (tablesEnsured) return;
  const sql = `
    CREATE TABLE IF NOT EXISTS sheet_progress (
      id           SERIAL PRIMARY KEY,
      user_id      INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      problem_key  VARCHAR(255) NOT NULL,
      title        VARCHAR(255),
      platform     VARCHAR(32),
      difficulty   VARCHAR(32),
      topic        VARCHAR(255),
      problem_url  TEXT,
      solved_at    TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(user_id, problem_key)
    );
    CREATE INDEX IF NOT EXISTS idx_sheet_progress_user_id ON sheet_progress(user_id);

    CREATE TABLE IF NOT EXISTS custom_sheets (
      id             SERIAL PRIMARY KEY,
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      sheet_id       VARCHAR(128) NOT NULL,
      name           VARCHAR(255) NOT NULL,
      provider       VARCHAR(100) NOT NULL DEFAULT 'Custom',
      description    TEXT,
      source_url     TEXT,
      color          VARCHAR(32) DEFAULT '#38BDF8',
      problems_json  JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at     TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE(user_id, sheet_id)
    );
    CREATE INDEX IF NOT EXISTS idx_custom_sheets_user_id ON custom_sheets(user_id);
  `;
  await query(sql);
  tablesEnsured = true;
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
 * GET /api/sheets/catalog
 */
router.get("/catalog", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const userId = await getOrCreateUserId(req.user);

    const customRows = await query(
      `SELECT sheet_id, name, provider, description, source_url, color,
              jsonb_array_length(problems_json) AS problem_count, created_at
       FROM custom_sheets
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [userId]
    );

    const customCatalog = customRows.rows.map((r) => ({
      id: r.sheet_id,
      name: r.name,
      provider: r.provider,
      providerKey: "custom",
      tag: "IMPORTED",
      icon: "🔗",
      color: r.color || "#38BDF8",
      desc: r.description || `Imported sheet from ${r.provider}`,
      approxCount: Number(r.problem_count) || 0,
      sourceUrl: r.source_url,
      isCustom: true,
    }));

    const solvedRows = await query(
      "SELECT problem_key FROM sheet_progress WHERE user_id = $1",
      [userId]
    );

    const allSheets = [...BUILTIN_SHEETS_CATALOG, ...customCatalog];
    const sheetCounts = await computePerSheetCounts(userId, allSheets);

    res.json({
      sheets: allSheets.map((s) => ({
        ...s,
        approxCount: sheetCounts[s.id]?.total || s.approxCount,
        solvedCount: sheetCounts[s.id]?.solved ?? null,
      })),
      solvedKeys: solvedRows.rows.map((r) => r.problem_key),
    });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/sheets/sync-platforms
 * Fetches solved problems from linked LeetCode, GFG & Codeforces accounts and marks them across sheets.
 */
router.post("/sync-platforms", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const userId = await getOrCreateUserId(req.user);
    const result = await syncPlatformSolvedToSheets(userId);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/sheets/sync-leetcode-full
 * Syncs all historical solved LeetCode problems via one-time session cookie or exported slugs JSON.
 */
router.post("/sync-leetcode-full", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const userId = await getOrCreateUserId(req.user);
    const result = await syncAllLeetCodeSolved(userId, req.body || {});
    res.json(result);
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/sheets/progress/all
 */
router.get("/progress/all", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const userId = await getOrCreateUserId(req.user);
    const result = await query(
      "SELECT problem_key FROM sheet_progress WHERE user_id = $1",
      [userId]
    );
    res.json({ solvedKeys: result.rows.map((r) => r.problem_key) });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/sheets/progress/toggle
 * Body: { problemKey, curatedId?, title?, platform?, difficulty?, topic?, link? }
 */
router.post("/progress/toggle", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const userId = await getOrCreateUserId(req.user);
    const { problemKey, curatedId, title, platform, difficulty, topic, link } = req.body;

    if (!problemKey) {
      return res.status(400).json({ error: "problemKey is required" });
    }

    const resolvedCuratedId =
      curatedId ||
      findCuratedProblemId({
        problemSlug: problemKey.includes(":") ? problemKey.split(":")[1] : "",
        title,
        url: link,
      });

    if (resolvedCuratedId) {
      const existingCurated = await query(
        "SELECT id FROM user_progress WHERE user_id = $1 AND problem_id = $2",
        [userId, resolvedCuratedId]
      );
      let solved;
      if (existingCurated.rows.length > 0) {
        await query(
          "DELETE FROM user_progress WHERE user_id = $1 AND problem_id = $2",
          [userId, resolvedCuratedId]
        );
        await query(
          "DELETE FROM sheet_progress WHERE user_id = $1 AND problem_key = $2",
          [userId, problemKey]
        );
        solved = false;
      } else {
        await query(
          `INSERT INTO user_progress (user_id, problem_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id, problem_id) DO NOTHING`,
          [userId, resolvedCuratedId]
        );
        solved = true;
      }
      return res.json({ problemKey, curatedId: resolvedCuratedId, solved });
    }

    const existing = await query(
      "SELECT id FROM sheet_progress WHERE user_id = $1 AND problem_key = $2",
      [userId, problemKey]
    );

    let solved;
    if (existing.rows.length > 0) {
      await query(
        "DELETE FROM sheet_progress WHERE user_id = $1 AND problem_key = $2",
        [userId, problemKey]
      );
      solved = false;
    } else {
      await query(
        `INSERT INTO sheet_progress (user_id, problem_key, title, platform, difficulty, topic, problem_url)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (user_id, problem_key) DO NOTHING`,
        [userId, problemKey, title || problemKey, platform || "LC", difficulty || "Medium", topic || "General", link || null]
      );
      solved = true;
    }

    res.json({ problemKey, curatedId: null, solved });
  } catch (err) {
    next(err);
  }
});

/**
 * POST /api/sheets/import
 * Imports a sheet from LeetCode Study Plan, Codeforces Rating Ladder, JSON URL, or raw links.
 */
router.post("/import", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const userId = await getOrCreateUserId(req.user);
    const { mode } = req.body;

    let name = "";
    let provider = "Custom";
    let description = "";
    let sourceUrl = null;
    let color = "#38BDF8";
    let problems = [];
    const sheetId = `custom-${Date.now().toString(36)}`;

    if (mode === "leetcode-studyplan") {
      const { planUrlOrSlug } = req.body;
      if (!planUrlOrSlug) return res.status(400).json({ error: "Study plan URL or slug is required" });
      const fetched = await fetchLeetCodeStudyPlan(planUrlOrSlug);
      name = fetched.name;
      provider = "LeetCode Study Plan";
      description = `Imported live from LeetCode Study Plan (${fetched.slug}).`;
      sourceUrl = fetched.sourceUrl;
      color = "#FFA116";
      problems = fetched.problems;
    } else if (mode === "codeforces-ladder") {
      const minRating = Math.max(800, parseInt(req.body.minRating, 10) || 800);
      const maxRating = Math.min(3500, parseInt(req.body.maxRating, 10) || 1200);
      const tag = String(req.body.tag || "").trim();
      const limit = Math.min(150, Math.max(10, parseInt(req.body.limit, 10) || 50));

      const fetched = await fetchCodeforcesLadder({ minRating, maxRating, tag, limit });
      name = fetched.name;
      provider = "Codeforces";
      description = `Top ${fetched.problems.length} Codeforces problems rated ${minRating}–${maxRating}${tag ? ` tagged "${tag}"` : ""}.`;
      sourceUrl = fetched.sourceUrl;
      color = "#38BDF8";
      problems = fetched.problems;
    } else if (mode === "json-url") {
      const { jsonUrl, customName } = req.body;
      if (!jsonUrl || !/^https?:\/\//i.test(jsonUrl)) {
        return res.status(400).json({ error: "A valid HTTP/HTTPS JSON URL is required" });
      }
      const r = await fetch(jsonUrl, { signal: AbortSignal.timeout(15000) });
      if (!r.ok) return res.status(502).json({ error: `Remote URL returned ${r.status}` });
      const raw = await r.json();

      const arr = Array.isArray(raw) ? raw : Array.isArray(raw?.problems) ? raw.problems : [];
      if (arr.length === 0) {
        return res.status(400).json({ error: "JSON did not contain an array of problems" });
      }

      problems = arr.slice(0, 500).map((item, idx) =>
        normalizeExternalProblem({
          title: item.title || item.problem || item.Problem || item.name || `Problem ${idx + 1}`,
          topic: item.topic || item.pattern || item.category || "General",
          difficulty: item.difficulty || item.Difficulty || "Medium",
          link: item.link || item.url || item.Practice_link || item.Problem_link || "#",
          sheetId,
          index: idx,
        })
      );
      name = customName?.trim() || "Imported JSON Sheet";
      provider = "External JSON";
      description = `Imported ${problems.length} problems from external JSON feed.`;
      sourceUrl = jsonUrl;
      color = "#A78BFA";
    } else if (mode === "links") {
      const { customName, rawText } = req.body;
      const lines = String(rawText || "")
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);

      if (lines.length === 0) {
        return res.status(400).json({ error: "Paste at least one problem URL or title" });
      }

      problems = lines.slice(0, 300).map((line, idx) => {
        const parts = line.split("|").map((s) => s.trim());
        if (parts.length >= 2) {
          return normalizeExternalProblem({
            title: parts[0],
            link: parts[1],
            difficulty: parts[2] || "Medium",
            topic: parts[3] || "Custom",
            sheetId,
            index: idx,
          });
        }
        const isUrl = /^https?:\/\//i.test(line);
        const derivedTitle = isUrl
          ? line
              .replace(/\/+$/, "")
              .split("/")
              .pop()
              .replace(/-/g, " ")
              .replace(/\b\w/g, (c) => c.toUpperCase())
          : line;

        return normalizeExternalProblem({
          title: derivedTitle,
          link: isUrl ? line : `https://leetcode.com/problemset/?search=${encodeURIComponent(line)}`,
          difficulty: "Medium",
          topic: "Custom",
          sheetId,
          index: idx,
        });
      });
      name = customName?.trim() || "My Custom Sheet";
      provider = "Custom List";
      description = `Custom collection with ${problems.length} problems.`;
      color = "#10B981";
    } else {
      return res.status(400).json({ error: "Unsupported import mode" });
    }

    if (problems.length === 0) {
      return res.status(400).json({ error: "No problems found to import" });
    }

    await query(
      `INSERT INTO custom_sheets (user_id, sheet_id, name, provider, description, source_url, color, problems_json)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [userId, sheetId, name, provider, description, sourceUrl, color, JSON.stringify(problems)]
    );

    res.json({
      success: true,
      sheet: {
        id: sheetId,
        name,
        provider,
        providerKey: "custom",
        tag: "IMPORTED",
        icon: "🔗",
        color,
        desc: description,
        approxCount: problems.length,
        sourceUrl,
        isCustom: true,
      },
      problems,
    });
  } catch (err) {
    next(err);
  }
});

/**
 * DELETE /api/sheets/custom/:sheetId
 */
router.delete("/custom/:sheetId", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const userId = await getOrCreateUserId(req.user);
    await query(
      "DELETE FROM custom_sheets WHERE user_id = $1 AND sheet_id = $2",
      [userId, req.params.sheetId]
    );
    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

/**
 * GET /api/sheets/:sheetId
 */
router.get("/:sheetId", async (req, res, next) => {
  try {
    await ensureSheetTables();
    const { sheetId } = req.params;
    const forceRefresh = req.query.refresh === "true";

    // Check custom sheets first if custom-*
    if (sheetId.startsWith("custom-")) {
      const userId = await getOrCreateUserId(req.user);
      const custom = await query(
        "SELECT * FROM custom_sheets WHERE user_id = $1 AND sheet_id = $2",
        [userId, sheetId]
      );
      if (custom.rows.length === 0) {
        return res.status(404).json({ error: "Custom sheet not found" });
      }
      const r = custom.rows[0];
      const probs = Array.isArray(r.problems_json) ? r.problems_json : [];
      return res.json({
        meta: {
          id: r.sheet_id,
          name: r.name,
          provider: r.provider,
          providerKey: "custom",
          tag: "IMPORTED",
          icon: "🔗",
          color: r.color || "#38BDF8",
          desc: r.description,
          approxCount: probs.length,
          sourceUrl: r.source_url,
          isCustom: true,
        },
        problems: probs,
        cached: false,
      });
    }

    const result = await getSheetProblems(sheetId, { forceRefresh });
    if (!result) {
      return res.status(404).json({ error: `Sheet "${sheetId}" not found` });
    }
    res.json(result);
  } catch (err) {
    next(err);
  }
});

export default router;
