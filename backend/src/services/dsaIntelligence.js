/**
 * DSA Intelligence Analyzer Service
 *
 * Computes real, data-driven topic proficiency scores (0–100), strong/weak topics,
 * platform & difficulty breakdowns, submission acceptance rates, and targeted
 * unsolved problem recommendations strictly from verified user data.
 */

import { query } from "../db.js";
import { curatedQuestions } from "../data/curatedProblems.js";
import { fetchLeetCodeIntelligence, fetchPlatformStats } from "./platformFetcher.js";

const CANONICAL_TOPICS = [
  "Arrays",
  "Strings",
  "Linked List",
  "Stack & Queue",
  "Binary Search",
  "Sorting",
  "Recursion & Backtracking",
  "Trees",
  "Binary Search Tree",
  "Heaps",
  "Hashing",
  "Graphs",
  "Dynamic Programming",
  "Greedy",
  "Tries",
  "Bit Manipulation",
  "Math & Number Theory",
];

// Core interview priority order used when breaking ties among weak/unstarted topics
const TOPIC_INTERVIEW_PRIORITY = {
  "Arrays": 1,
  "Strings": 2,
  "Hashing": 3,
  "Binary Search": 4,
  "Linked List": 5,
  "Stack & Queue": 6,
  "Trees": 7,
  "Dynamic Programming": 8,
  "Graphs": 9,
  "Recursion & Backtracking": 10,
  "Heaps": 11,
  "Greedy": 12,
  "Binary Search Tree": 13,
  "Sorting": 14,
  "Bit Manipulation": 15,
  "Tries": 16,
  "Math & Number Theory": 17,
};

// Target solved count benchmarks for external LeetCode topic depth scaling
const TOPIC_EXTERNAL_BENCHMARKS = {
  "Arrays": 120,
  "Strings": 65,
  "Hashing": 55,
  "Binary Search": 35,
  "Linked List": 25,
  "Stack & Queue": 35,
  "Sorting": 40,
  "Recursion & Backtracking": 25,
  "Trees": 45,
  "Binary Search Tree": 15,
  "Heaps": 18,
  "Graphs": 35,
  "Dynamic Programming": 55,
  "Greedy": 30,
  "Tries": 8,
  "Bit Manipulation": 30,
  "Math & Number Theory": 55,
};

// Maps LeetCode tagSlug values cleanly to our 17 canonical DSA topics
const LC_SLUG_TO_TOPIC = {
  "array": "Arrays",
  "matrix": "Arrays",
  "sliding-window": "Arrays",
  "prefix-sum": "Arrays",
  "two-pointers": "Arrays",
  "string": "Strings",
  "string-matching": "Strings",
  "linked-list": "Linked List",
  "doubly-linked-list": "Linked List",
  "stack": "Stack & Queue",
  "queue": "Stack & Queue",
  "monotonic-stack": "Stack & Queue",
  "monotonic-queue": "Stack & Queue",
  "binary-search": "Binary Search",
  "sorting": "Sorting",
  "merge-sort": "Sorting",
  "quickselect": "Sorting",
  "backtracking": "Recursion & Backtracking",
  "recursion": "Recursion & Backtracking",
  "tree": "Trees",
  "binary-tree": "Trees",
  "binary-search-tree": "Binary Search Tree",
  "heap-priority-queue": "Heaps",
  "hash-table": "Hashing",
  "graph": "Graphs",
  "union-find": "Graphs",
  "topological-sort": "Graphs",
  "shortest-path": "Graphs",
  "dynamic-programming": "Dynamic Programming",
  "memoization": "Dynamic Programming",
  "greedy": "Greedy",
  "trie": "Tries",
  "bit-manipulation": "Bit Manipulation",
  "bitmask": "Bit Manipulation",
  "math": "Math & Number Theory",
  "number-theory": "Math & Number Theory",
  "combinatorics": "Math & Number Theory",
};

function mapExternalTopicLabel(rawTopic) {
  const lower = String(rawTopic || "").toLowerCase();
  if (CANONICAL_TOPICS.includes(rawTopic)) return rawTopic;
  if (lower.includes("array") || lower.includes("sliding window") || lower.includes("two pointer") || lower.includes("matrix")) return "Arrays";
  if (lower.includes("string")) return "Strings";
  if (lower.includes("linked list") || lower.includes("linkedlist")) return "Linked List";
  if (lower.includes("stack") || lower.includes("queue")) return "Stack & Queue";
  if (lower.includes("binary search tree") || lower.includes("bst")) return "Binary Search Tree";
  if (lower.includes("binary search")) return "Binary Search";
  if (lower.includes("sort")) return "Sorting";
  if (lower.includes("recursion") || lower.includes("backtrack")) return "Recursion & Backtracking";
  if (lower.includes("tree")) return "Trees";
  if (lower.includes("heap") || lower.includes("priority queue")) return "Heaps";
  if (lower.includes("hash")) return "Hashing";
  if (lower.includes("graph") || lower.includes("bfs") || lower.includes("dfs")) return "Graphs";
  if (lower.includes("dp") || lower.includes("dynamic programming")) return "Dynamic Programming";
  if (lower.includes("greedy") || lower.includes("interval")) return "Greedy";
  if (lower.includes("trie")) return "Tries";
  if (lower.includes("bit")) return "Bit Manipulation";
  if (lower.includes("math") || lower.includes("number")) return "Math & Number Theory";
  return null;
}

function difficultyWeight(diff) {
  const d = String(diff || "").toLowerCase();
  if (d === "hard") return 3;
  if (d === "medium") return 2;
  return 1;
}

/**
 * Fetch and compute complete DSA Intelligence snapshot for a user.
 */
export async function buildUserIntelligenceSnapshot(userId, { refreshPlatforms = false } = {}) {
  // 1. Load linked platform connections & cached stats
  const connRes = await query(
    "SELECT platform, username FROM platform_connections WHERE user_id = $1",
    [userId]
  );
  const connections = {};
  connRes.rows.forEach((r) => {
    connections[r.platform] = r.username;
  });

  const cacheRes = await query(
    "SELECT platform, stats_json, fetched_at FROM platform_stats_cache WHERE user_id = $1",
    [userId]
  );
  const cachedStats = {};
  cacheRes.rows.forEach((r) => {
    cachedStats[r.platform] = { stats: r.stats_json, fetchedAt: r.fetched_at };
  });

  // 2. Fetch live/cached LeetCode intelligence (includes tagProblemCounts + acceptance rate)
  let leetcodeIntel = null;
  let leetcodeError = null;
  if (connections.leetcode) {
    try {
      leetcodeIntel = await fetchLeetCodeIntelligence(connections.leetcode);
    } catch (err) {
      leetcodeError = err.message;
      if (cachedStats.leetcode?.stats) {
        const c = cachedStats.leetcode.stats;
        leetcodeIntel = {
          username: connections.leetcode,
          ranking: c.ranking || 0,
          total: c.total || 0,
          easy: c.easy || 0,
          medium: c.medium || 0,
          hard: c.hard || 0,
          submissionStats: null,
          tagCounts: [],
          fromCacheFallback: true,
        };
      }
    }
  }

  // 3. Fetch live/cached GFG stats (reusing existing platformFetcher)
  let gfgStats = null;
  let gfgError = null;
  if (connections.gfg) {
    const cachedGfg = cachedStats.gfg;
    const cachedScoreMissing =
      cachedGfg?.stats?.total > 0 && !cachedGfg?.stats?.score;
    const isFresh =
      cachedGfg &&
      !refreshPlatforms &&
      !cachedScoreMissing &&
      Date.now() - new Date(cachedGfg.fetchedAt).getTime() < 5 * 60 * 1000;

    if (isFresh && cachedGfg.stats) {
      gfgStats = cachedGfg.stats;
    } else {
      try {
        gfgStats = await fetchPlatformStats("gfg", connections.gfg);
        await query(
          `INSERT INTO platform_stats_cache (user_id, platform, stats_json, fetched_at)
           VALUES ($1, 'gfg', $2, NOW())
           ON CONFLICT (user_id, platform)
           DO UPDATE SET stats_json = EXCLUDED.stats_json, fetched_at = NOW()`,
          [userId, JSON.stringify(gfgStats)]
        );
      } catch (err) {
        gfgError = err.message;
        if (cachedGfg?.stats) {
          gfgStats = cachedGfg.stats;
        }
      }
    }
  }

  // 4. Load user's solved problems from PostgreSQL (curated, external sheets, logged submissions)
  const progRes = await query(
    "SELECT problem_id, solved_at FROM user_progress WHERE user_id = $1",
    [userId]
  );
  const solvedCuratedIds = new Set(progRes.rows.map((r) => r.problem_id));

  let sheetSolvedRows = [];
  try {
    const spRes = await query(
      "SELECT problem_key, title, platform, difficulty, topic, problem_url FROM sheet_progress WHERE user_id = $1",
      [userId]
    );
    sheetSolvedRows = spRes.rows;
  } catch {
    // sheet_progress table optional
  }

  let loggedSubRows = [];
  try {
    const lsRes = await query(
      "SELECT platform, problem_slug, title, difficulty, tags FROM logged_submissions WHERE user_id = $1",
      [userId]
    );
    loggedSubRows = lsRes.rows;
  } catch {
    // logged_submissions table optional
  }

  // 5. Aggregate LeetCode tag counts per canonical topic without double-counting overlapping tags
  const lcTopicMap = {};
  CANONICAL_TOPICS.forEach((t) => {
    lcTopicMap[t] = { maxPrimaryTag: 0, matchedTags: [] };
  });

  if (leetcodeIntel?.tagCounts?.length) {
    for (const tag of leetcodeIntel.tagCounts) {
      const canonical = LC_SLUG_TO_TOPIC[tag.tagSlug];
      if (!canonical) continue;
      const count = Number(tag.problemsSolved) || 0;
      if (count > 0) {
        lcTopicMap[canonical].matchedTags.push({ name: tag.tagName, solved: count });
        if (count > lcTopicMap[canonical].maxPrimaryTag) {
          lcTopicMap[canonical].maxPrimaryTag = count;
        }
      }
    }
  }

  // 6. Aggregate sheet_progress & logged_submissions by canonical topic
  const extraTopicSolves = {};
  CANONICAL_TOPICS.forEach((t) => {
    extraTopicSolves[t] = { count: 0, easy: 0, medium: 0, hard: 0, gfgCount: 0, lcCount: 0 };
  });

  const seenExtraKeys = new Set();
  for (const row of sheetSolvedRows) {
    const mappedTopic = mapExternalTopicLabel(row.topic);
    if (!mappedTopic || seenExtraKeys.has(row.problem_key)) continue;
    seenExtraKeys.add(row.problem_key);
    extraTopicSolves[mappedTopic].count += 1;
    const d = String(row.difficulty || "Medium").toLowerCase();
    if (d === "easy") extraTopicSolves[mappedTopic].easy += 1;
    else if (d === "hard") extraTopicSolves[mappedTopic].hard += 1;
    else extraTopicSolves[mappedTopic].medium += 1;

    if (String(row.platform).toUpperCase() === "GFG") extraTopicSolves[mappedTopic].gfgCount += 1;
    else extraTopicSolves[mappedTopic].lcCount += 1;
  }

  for (const row of loggedSubRows) {
    const slugKey = `${row.platform}:${row.problem_slug}`.toLowerCase();
    if (seenExtraKeys.has(slugKey)) continue;
    seenExtraKeys.add(slugKey);
    const tagsArr = Array.isArray(row.tags) ? row.tags : [];
    const mappedTopic = tagsArr.map(mapExternalTopicLabel).find(Boolean);
    if (!mappedTopic) continue;
    extraTopicSolves[mappedTopic].count += 1;
    const d = String(row.difficulty || "Medium").toLowerCase();
    if (d === "easy") extraTopicSolves[mappedTopic].easy += 1;
    else if (d === "hard") extraTopicSolves[mappedTopic].hard += 1;
    else extraTopicSolves[mappedTopic].medium += 1;
    if (String(row.platform).toLowerCase().includes("gfg") || String(row.platform).toLowerCase().includes("geeks")) {
      extraTopicSolves[mappedTopic].gfgCount += 1;
    }
  }

  // Overall LeetCode acceptance efficiency (0–1 scale, null if LC not connected)
  const lcOverallAcceptance = leetcodeIntel?.submissionStats?.all?.acceptanceRate ?? null;

  // 7. Compute per-topic metrics and proficiency scores (0–100)
  const topicAnalysis = CANONICAL_TOPICS.map((topic) => {
    const topicQuestions = curatedQuestions.filter((q) => q.topic === topic);
    const curatedTotal = topicQuestions.length;

    let curatedSolved = 0;
    let curatedEasy = 0;
    let curatedMedium = 0;
    let curatedHard = 0;
    let solvedWeight = 0;
    let totalWeight = 0;

    for (const q of topicQuestions) {
      const w = difficultyWeight(q.difficulty);
      totalWeight += w;
      if (solvedCuratedIds.has(q.id)) {
        curatedSolved += 1;
        solvedWeight += w;
        if (q.difficulty === "Easy") curatedEasy += 1;
        else if (q.difficulty === "Medium") curatedMedium += 1;
        else if (q.difficulty === "Hard") curatedHard += 1;
      }
    }

    const extra = extraTopicSolves[topic];
    const lcTagSolved = lcTopicMap[topic].maxPrimaryTag;
    const lcTopTags = lcTopicMap[topic].matchedTags
      .sort((a, b) => b.solved - a.solved)
      .slice(0, 3);

    // Avoid double-counting curated LC solves against LC tag count
    const externalCount = Math.max(lcTagSolved, extra.lcCount) + extra.gfgCount;
    const totalEvidence = Math.max(curatedSolved + extra.gfgCount, externalCount);

    const easyTotal = curatedEasy + extra.easy;
    const mediumTotal = curatedMedium + extra.medium;
    const hardTotal = curatedHard + extra.hard;

    // Score calculation (0-100), strictly grounded in real evidence:
    let proficiencyScore = 0;
    if (totalEvidence > 0) {
      // Component 1: Best-evidence topic coverage (0–70 pts)
      // Uses whichever source has deeper coverage (LeetCode tag depth or curated sheet mastery)
      // plus a 15% bonus blend so completing both pushes toward 100.
      const curatedRatio = totalWeight > 0 ? solvedWeight / totalWeight : 0;
      const benchmark = TOPIC_EXTERNAL_BENCHMARKS[topic] || 25;
      const depthCount = lcTagSolved > 0 ? lcTagSolved + extra.gfgCount : curatedSolved + extra.count;
      const externalRatio = Math.min(1, depthCount / benchmark);

      const primaryCoverage = Math.max(curatedRatio, externalRatio);
      const secondaryCoverage = Math.min(curatedRatio, externalRatio);
      const coveragePts = (primaryCoverage * 0.88 + secondaryCoverage * 0.12) * 70;

      // Component 2: Difficulty rigor & acceptance quality (0–30 pts)
      let rigorRatio = 0;
      if (lcTagSolved > 0 && leetcodeIntel?.total > 0) {
        // Real LeetCode account-wide Medium/Hard ratio (weighted)
        const weightedSolved =
          (leetcodeIntel.easy || 0) * 0.5 +
          (leetcodeIntel.medium || 0) * 1.15 +
          (leetcodeIntel.hard || 0) * 1.8;
        rigorRatio = Math.min(1, weightedSolved / Math.max(1, leetcodeIntel.total));
      } else {
        const topicWeighted = easyTotal * 0.5 + mediumTotal * 1.1 + hardTotal * 1.8;
        rigorRatio = Math.min(1, topicWeighted / Math.max(1, totalEvidence));
      }
      // Scale rigor by topic exposure so 1 solved problem doesn't get full 20 rigor pts
      const exposureFactor = Math.min(1, Math.max(curatedRatio * 1.5, externalRatio * 1.25));
      const rigorPts = rigorRatio * exposureFactor * 20;

      const acceptancePts =
        lcOverallAcceptance !== null
          ? Math.min(10, (lcOverallAcceptance / 75) * 10) * exposureFactor
          : curatedRatio * 10;

      proficiencyScore = Math.min(100, Math.round(coveragePts + rigorPts + acceptancePts));
    }

    let status = "Weak";
    if (proficiencyScore >= 70) status = "Strong";
    else if (proficiencyScore >= 40) status = "Moderate";

    return {
      topic,
      proficiencyScore,
      status,
      curatedSolved,
      curatedTotal,
      lcTagSolved,
      lcTopTags,
      extraSheetSolved: extra.count,
      totalEvidence,
      easySolved: easyTotal,
      mediumSolved: mediumTotal,
      hardSolved: hardTotal,
    };
  });

  // 8. Identify strong and weak topics accurately
  const totalTrackerSolved = solvedCuratedIds.size + sheetSolvedRows.length;
  const totalLcSolved = leetcodeIntel?.total || 0;
  const totalGfgSolved = gfgStats?.total || 0;
  const hasAnyData = totalTrackerSolved > 0 || totalLcSolved > 0 || totalGfgSolved > 0;

  const strongTopics = [...topicAnalysis]
    .filter((t) => t.totalEvidence > 0 && t.proficiencyScore >= 55)
    .sort((a, b) => b.proficiencyScore - a.proficiencyScore || b.totalEvidence - a.totalEvidence)
    .slice(0, 6);

  // Weak topics: lowest proficiency, breaking ties by interview priority
  const weakTopics = [...topicAnalysis]
    .filter((t) => t.proficiencyScore < 55)
    .sort((a, b) => {
      if (a.proficiencyScore !== b.proficiencyScore) {
        return a.proficiencyScore - b.proficiencyScore;
      }
      return (TOPIC_INTERVIEW_PRIORITY[a.topic] || 99) - (TOPIC_INTERVIEW_PRIORITY[b.topic] || 99);
    })
    .slice(0, 6);

  // 9. Recommend real UNSOLVED problems targeting weak topics
  const weakTopicTargetList = weakTopics.length > 0
    ? weakTopics
    : [...topicAnalysis].sort((a, b) => a.proficiencyScore - b.proficiencyScore).slice(0, 5);

  const recommendedProblems = [];
  const usedProblemIds = new Set();

  for (const wt of weakTopicTargetList) {
    const unsolvedInTopic = curatedQuestions.filter(
      (q) => q.topic === wt.topic && !solvedCuratedIds.has(q.id) && !usedProblemIds.has(q.id)
    );

    // Order difficulty appropriately: Easy -> Medium -> Hard when score is low (<30), else Medium -> Easy -> Hard
    unsolvedInTopic.sort((a, b) => {
      const orderLow = { Easy: 1, Medium: 2, Hard: 3 };
      const orderMid = { Medium: 1, Easy: 2, Hard: 3 };
      const map = wt.proficiencyScore < 30 ? orderLow : orderMid;
      return (map[a.difficulty] || 2) - (map[b.difficulty] || 2);
    });

    for (const q of unsolvedInTopic.slice(0, 2)) {
      usedProblemIds.add(q.id);
      recommendedProblems.push({
        id: q.id,
        title: q.title,
        topic: q.topic,
        difficulty: q.difficulty,
        platform: q.platform,
        link: q.link,
        topicScore: wt.proficiencyScore,
        reason:
          wt.totalEvidence === 0
            ? `Unstarted ${q.topic} foundation (${q.difficulty})`
            : `${q.topic} proficiency ${wt.proficiencyScore}/100 — builds ${q.difficulty.toLowerCase()} mastery`,
      });
      if (recommendedProblems.length >= 12) break;
    }
    if (recommendedProblems.length >= 12) break;
  }

  // 10. Overall readiness score
  const overallReadiness = hasAnyData
    ? Math.round(
        topicAnalysis.reduce((sum, t) => sum + t.proficiencyScore, 0) / topicAnalysis.length
      )
    : 0;

  // Real difficulty summary combining LC + GFG + Curated fallback
  const difficultySummary = {
    leetcode: leetcodeIntel
      ? {
          username: leetcodeIntel.username,
          total: leetcodeIntel.total,
          easy: leetcodeIntel.easy,
          medium: leetcodeIntel.medium,
          hard: leetcodeIntel.hard,
          ranking: leetcodeIntel.ranking,
          acceptanceRates: leetcodeIntel.submissionStats
            ? {
                all: leetcodeIntel.submissionStats.all.acceptanceRate,
                easy: leetcodeIntel.submissionStats.easy.acceptanceRate,
                medium: leetcodeIntel.submissionStats.medium.acceptanceRate,
                hard: leetcodeIntel.submissionStats.hard.acceptanceRate,
                totalSubmissions: leetcodeIntel.submissionStats.all.totalSub,
                acceptedSubmissions: leetcodeIntel.submissionStats.all.acSub,
              }
            : null,
        }
      : null,
    gfg: gfgStats
      ? {
          username: gfgStats.username,
          total: gfgStats.total,
          easy: gfgStats.easy,
          medium: gfgStats.medium,
          hard: gfgStats.hard,
          score: gfgStats.score || 0,
        }
      : null,
    tracker: {
      curatedSolved: solvedCuratedIds.size,
      curatedTotal: curatedQuestions.length,
      sheetSolved: sheetSolvedRows.length,
      easy: topicAnalysis.reduce((s, t) => s + (curatedQuestions.filter((q) => q.topic === t.topic && q.difficulty === "Easy" && solvedCuratedIds.has(q.id)).length), 0),
      medium: topicAnalysis.reduce((s, t) => s + (curatedQuestions.filter((q) => q.topic === t.topic && q.difficulty === "Medium" && solvedCuratedIds.has(q.id)).length), 0),
      hard: topicAnalysis.reduce((s, t) => s + (curatedQuestions.filter((q) => q.topic === t.topic && q.difficulty === "Hard" && solvedCuratedIds.has(q.id)).length), 0),
    },
  };

  return {
    generatedAt: new Date().toISOString(),
    hasAnyData,
    connectedProfiles: {
      leetcode: connections.leetcode || null,
      gfg: connections.gfg || null,
      codeforces: connections.codeforces || null,
    },
    fetchWarnings: [
      leetcodeError ? `LeetCode: ${leetcodeError}` : null,
      gfgError ? `GeeksforGeeks: ${gfgError}` : null,
    ].filter(Boolean),
    overview: {
      overallReadiness,
      totalCuratedSolved: solvedCuratedIds.size,
      totalCuratedQuestions: curatedQuestions.length,
      totalExternalSheetSolved: sheetSolvedRows.length,
      totalLcSolved,
      totalGfgSolved,
      overallAcceptanceRate: lcOverallAcceptance,
      strongTopicCount: topicAnalysis.filter((t) => t.status === "Strong").length,
      moderateTopicCount: topicAnalysis.filter((t) => t.status === "Moderate").length,
      weakTopicCount: topicAnalysis.filter((t) => t.status === "Weak").length,
    },
    difficultySummary,
    topicAnalysis,
    strongTopics,
    weakTopics,
    recommendedProblems,
  };
}
