/**
 * External DSA Sheet Fetcher Service
 *
 * Fetches, normalizes, and caches real curated DSA sheets from:
 * - Striver / TakeUForward (SDE Sheet, A2Z Sheet, 79 Sheet, CP Sheet)
 * - NeetCode (NeetCode 150, Blind 75, NeetCode All)
 * - LeetCode Study Plans (Top Interview 150, LeetCode 75, or any studyPlan slug)
 * - Codeforces Rating Ladders (via Codeforces public problemset API)
 */

import { curatedQuestions, findCuratedProblemId } from "../data/curatedProblems.js";

const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
const sheetCache = new Map();

const NEETCODE_DATA_URL =
  "https://raw.githubusercontent.com/neetcode-gh/leetcode/main/.problemSiteData.json";

const STRIVER_URLS = {
  "striver-sde":
    "https://raw.githubusercontent.com/Dannavv/Striver-Resources-Scraper/main/extracted_data/striever_sde_sheet.json",
  "striver-a2z":
    "https://raw.githubusercontent.com/Dannavv/Striver-Resources-Scraper/main/extracted_data/striever_a2z_sheet.json",
  "striver-79":
    "https://raw.githubusercontent.com/Dannavv/Striver-Resources-Scraper/main/extracted_data/striever_79_sheet.json",
  "striver-cp":
    "https://raw.githubusercontent.com/Dannavv/Striver-Resources-Scraper/main/extracted_data/striever_cp_sheet.json",
};

export const BUILTIN_SHEETS_CATALOG = [
  {
    id: "all",
    name: "Master Curated 250",
    provider: "DSA Tracker",
    providerKey: "curated",
    tag: "MASTER",
    icon: "📚",
    color: "#F59E0B",
    desc: "Built-in master collection of 250 curated DSA problems across 17 topics.",
    approxCount: curatedQuestions.length,
    sourceUrl: null,
  },
  {
    id: "striver-sde",
    name: "Striver's SDE Sheet",
    provider: "TakeUForward",
    providerKey: "striver",
    tag: "STRIVER",
    icon: "🎯",
    color: "#EA580C",
    desc: "Day-by-day 191 top interview problems curated by Striver (TakeUForward).",
    approxCount: 191,
    sourceUrl: "https://takeuforward.org/interviews/strivers-sde-sheet-top-coding-interview-problems/",
  },
  {
    id: "striver-a2z",
    name: "Striver's A2Z DSA Sheet",
    provider: "TakeUForward",
    providerKey: "striver",
    tag: "ROADMAP",
    icon: "🗺️",
    color: "#F97316",
    desc: "Complete 455-problem A-to-Z DSA course roadmap from basics to DP & Graphs.",
    approxCount: 455,
    sourceUrl: "https://takeuforward.org/strivers-a2z-dsa-course/strivers-a2z-dsa-course-sheet-2/",
  },
  {
    id: "striver-79",
    name: "Striver's 79 Sheet",
    provider: "TakeUForward",
    providerKey: "striver",
    tag: "LAST MINUTE",
    icon: "⚡",
    color: "#FB923C",
    desc: "79 high-impact problems for quick last-minute interview revision.",
    approxCount: 79,
    sourceUrl: "https://takeuforward.org/interview-sheets/strivers-79-last-moment-dsa-sheet-ace-interviews",
  },
  {
    id: "striver-cp",
    name: "Striver's CP Sheet",
    provider: "TakeUForward · CF",
    providerKey: "striver",
    tag: "CP",
    icon: "⚔️",
    color: "#38BDF8",
    desc: "298 competitive programming Codeforces problems ordered topic by topic.",
    approxCount: 298,
    sourceUrl: "https://takeuforward.org/interview-experience/strivers-cp-sheet",
  },
  {
    id: "neetcode-150",
    name: "NeetCode 150",
    provider: "NeetCode",
    providerKey: "neetcode",
    tag: "FAANG",
    icon: "🚀",
    color: "#FFA116",
    desc: "150 pattern-based LeetCode problems with video walkthroughs across 18 topics.",
    approxCount: 150,
    sourceUrl: "https://neetcode.io/practice",
  },
  {
    id: "blind-75",
    name: "Blind 75",
    provider: "NeetCode · Blind",
    providerKey: "neetcode",
    tag: "ESSENTIAL",
    icon: "🔮",
    color: "#10B981",
    desc: "The classic 75 essential coding interview problems curated by Blind & NeetCode.",
    approxCount: 75,
    sourceUrl: "https://neetcode.io/practice",
  },
  {
    id: "neetcode-all",
    name: "NeetCode All (450)",
    provider: "NeetCode",
    providerKey: "neetcode",
    tag: "COMPLETE",
    icon: "🧠",
    color: "#34D399",
    desc: "Full 450-problem NeetCode practice library organized by coding patterns.",
    approxCount: 450,
    sourceUrl: "https://neetcode.io/practice",
  },
  {
    id: "lc-top-interview-150",
    name: "Top Interview 150",
    provider: "LeetCode Study Plan",
    providerKey: "leetcode",
    tag: "LEETCODE",
    icon: "💼",
    color: "#FBBF24",
    desc: "Official LeetCode Top Interview 150 study plan fetched live from LeetCode.",
    approxCount: 150,
    sourceUrl: "https://leetcode.com/studyplan/top-interview-150/",
  },
  {
    id: "lc-75",
    name: "LeetCode 75",
    provider: "LeetCode Study Plan",
    providerKey: "leetcode",
    tag: "LEETCODE 75",
    icon: "🔥",
    color: "#F59E0B",
    desc: "Official LeetCode 75 study plan for fast interview prep, fetched live.",
    approxCount: 75,
    sourceUrl: "https://leetcode.com/studyplan/leetcode-75/",
  },
];

// ─── Normalization Helpers ────────────────────────────────────────────────

function detectPlatformFromUrl(url) {
  const lower = (url || "").toLowerCase();
  if (lower.includes("leetcode.com")) return "LC";
  if (lower.includes("geeksforgeeks.org")) return "GFG";
  if (lower.includes("codeforces.com")) return "CF";
  if (lower.includes("naukri.com") || lower.includes("codingninjas.com")) return "CN";
  if (lower.includes("takeuforward.org")) return "TUF";
  return "LC";
}

function normalizeDifficulty(diff) {
  const d = String(diff || "").toLowerCase().trim();
  if (d === "easy" || d === "basic" || d === "school") return "Easy";
  if (d === "hard") return "Hard";
  return "Medium";
}

function extractSlugFromUrl(url) {
  if (!url) return "";
  const lc = url.match(/leetcode\.com\/problems\/([^/?#]+)/i);
  if (lc) return `lc:${lc[1].toLowerCase()}`;

  const cfProb = url.match(/codeforces\.com\/problemset\/problem\/(\d+)\/([A-Z\d]+)/i);
  if (cfProb) return `cf:${cfProb[1]}${cfProb[2].toLowerCase()}`;

  const cfContest = url.match(/codeforces\.com\/contest\/(\d+)\/problem\/([A-Z\d]+)/i);
  if (cfContest) return `cf:${cfContest[1]}${cfContest[2].toLowerCase()}`;

  const gfg = url.match(/geeksforgeeks\.org\/(?:problems\/)?([^/?#]+)/i);
  if (gfg) return `gfg:${gfg[1].toLowerCase()}`;

  const tuf = url.match(/takeuforward\.org\/(?:plus\/dsa\/problems\/|data-structure\/)([^/?#]+)/i);
  if (tuf) return `tuf:${tuf[1].toLowerCase()}`;

  return "";
}

function buildProblemKey({ link, title, sheetId, index }) {
  const slugKey = extractSlugFromUrl(link);
  if (slugKey) return slugKey;

  const normTitle = String(title || `problem-${index}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `${sheetId}:${normTitle || index}`;
}

function normalizeExternalProblem({
  title,
  topic,
  difficulty,
  link,
  editorialLink = null,
  videoLink = null,
  platform = null,
  sheetId,
  index,
}) {
  const cleanTitle = String(title || "Untitled Problem").trim();
  const cleanLink = String(link || editorialLink || "#").trim();
  const detectedPlatform = platform || detectPlatformFromUrl(cleanLink);
  const problemKey = buildProblemKey({
    link: cleanLink,
    title: cleanTitle,
    sheetId,
    index,
  });

  // Match against built-in curated 250 questions so solved state shares automatically
  const rawSlug = problemKey.includes(":") ? problemKey.split(":")[1] : "";
  const curatedId = findCuratedProblemId({
    problemSlug: rawSlug,
    title: cleanTitle,
    url: cleanLink,
  });

  return {
    id: problemKey,
    problemKey,
    curatedId: curatedId || null,
    title: cleanTitle,
    topic: String(topic || "General").trim(),
    difficulty: normalizeDifficulty(difficulty),
    platform: detectedPlatform,
    link: cleanLink,
    editorialLink: editorialLink || null,
    videoLink: videoLink || null,
  };
}

// ─── Fetchers per Provider ────────────────────────────────────────────────

async function fetchStriverSheet(sheetId) {
  const url = STRIVER_URLS[sheetId];
  if (!url) throw new Error(`Unknown Striver sheet: ${sheetId}`);

  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Failed to fetch Striver sheet (${res.status})`);
  const data = await res.json();

  const problems = [];
  let idx = 0;

  const pushProblem = (p, sectionName) => {
    const practiceUrl =
      p.Practice_link && p.Practice_link.startsWith("http")
        ? p.Practice_link
        : p.Codeforces_link && p.Codeforces_link.startsWith("http")
        ? p.Codeforces_link
        : p.col3_link && p.col3_link.startsWith("http")
        ? p.col3_link
        : p.Problem_link;

    const editorialUrl =
      p["Resource(Free)_link"] && p["Resource(Free)_link"].startsWith("http")
        ? p["Resource(Free)_link"]
        : p.Problem_link && p.Problem_link.startsWith("http") && p.Problem_link !== practiceUrl
        ? p.Problem_link
        : null;

    const cleanSection = String(sectionName || "General")
      .replace(/^Day\s+\d+:\s*/i, (m) => m)
      .trim();

    problems.push(
      normalizeExternalProblem({
        title: p.Problem,
        topic: cleanSection,
        difficulty: p.Difficulty || (sheetId === "striver-cp" ? "Medium" : "Medium"),
        link: practiceUrl,
        editorialLink: editorialUrl,
        platform: sheetId === "striver-cp" ? "CF" : detectPlatformFromUrl(practiceUrl),
        sheetId,
        index: idx++,
      })
    );
  };

  if (Array.isArray(data)) {
    // SDE, 79, CP sheets: array of { day / label, problems: [...] }
    for (const group of data) {
      const sectionName = group.day || group.label || "General";
      for (const p of group.problems || []) {
        if (p?.Problem) pushProblem(p, sectionName);
      }
    }
  } else if (data && typeof data === "object") {
    // A2Z sheet: { "Step 1 : ...": { "Lec 1: ...": [...] } }
    for (const [stepName, lectures] of Object.entries(data)) {
      const shortStep = stepName.split(":")[0].trim() + ": " + (stepName.split(":").slice(1).join(":").trim() || "");
      if (lectures && typeof lectures === "object") {
        for (const [lecName, list] of Object.entries(lectures)) {
          const sectionLabel = `${shortStep} · ${lecName.split(":")[0].trim()}`;
          if (Array.isArray(list)) {
            for (const p of list) {
              if (p?.Problem) pushProblem(p, sectionLabel);
            }
          }
        }
      }
    }
  }

  return problems;
}

let neetcodeRawCache = null;
let neetcodeRawCacheAt = 0;

async function getNeetCodeRawData(forceRefresh = false) {
  if (!forceRefresh && neetcodeRawCache && Date.now() - neetcodeRawCacheAt < CACHE_TTL_MS) {
    return neetcodeRawCache;
  }
  const res = await fetch(NEETCODE_DATA_URL, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`Failed to fetch NeetCode data (${res.status})`);
  const data = await res.json();
  if (!Array.isArray(data)) throw new Error("Unexpected NeetCode data format");
  neetcodeRawCache = data;
  neetcodeRawCacheAt = Date.now();
  return data;
}

async function fetchNeetCodeSheet(sheetId, forceRefresh = false) {
  const data = await getNeetCodeRawData(forceRefresh);

  let filtered = data;
  if (sheetId === "neetcode-150") filtered = data.filter((x) => x.neetcode150);
  else if (sheetId === "blind-75") filtered = data.filter((x) => x.blind75);

  return filtered.map((item, idx) => {
    const slugPath = String(item.link || "").replace(/^\/+|\/+$/g, "");
    const lcUrl = slugPath.startsWith("http")
      ? slugPath
      : `https://leetcode.com/problems/${slugPath}/`;
    const videoUrl = item.video ? `https://www.youtube.com/watch?v=${item.video}` : null;

    return normalizeExternalProblem({
      title: item.problem,
      topic: item.pattern || "General",
      difficulty: item.difficulty,
      link: lcUrl,
      videoLink: videoUrl,
      platform: "LC",
      sheetId,
      index: idx,
    });
  });
}

export async function fetchLeetCodeStudyPlan(planSlug) {
  const cleanSlug = String(planSlug || "")
    .trim()
    .replace(/^https?:\/\/leetcode\.com\/studyplan\//i, "")
    .replace(/\/.*$/, "")
    .trim();

  if (!cleanSlug) throw new Error("Invalid LeetCode study plan slug or URL");

  const res = await fetch("https://leetcode.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://leetcode.com",
      Referer: "https://leetcode.com/",
    },
    body: JSON.stringify({
      query: `query studyPlanV2Detail($planSlug: String!) {
        studyPlanV2Detail(planSlug: $planSlug) {
          slug
          name
          planSubGroups {
            name
            questions {
              title
              titleSlug
              difficulty
              topicTags { name }
            }
          }
        }
      }`,
      variables: { planSlug: cleanSlug },
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!res.ok) throw new Error(`LeetCode GraphQL returned ${res.status}`);
  const payload = await res.json();
  const plan = payload?.data?.studyPlanV2Detail;

  if (!plan) {
    throw new Error(`LeetCode study plan "${cleanSlug}" not found`);
  }

  const problems = [];
  let idx = 0;
  for (const group of plan.planSubGroups || []) {
    for (const q of group.questions || []) {
      problems.push(
        normalizeExternalProblem({
          title: q.title,
          topic: group.name || q.topicTags?.[0]?.name || "General",
          difficulty: q.difficulty,
          link: `https://leetcode.com/problems/${q.titleSlug}/`,
          platform: "LC",
          sheetId: `lc-${cleanSlug}`,
          index: idx++,
        })
      );
    }
  }

  return {
    name: plan.name,
    slug: plan.slug,
    sourceUrl: `https://leetcode.com/studyplan/${cleanSlug}/`,
    problems,
  };
}

export async function fetchCodeforcesLadder({ minRating = 800, maxRating = 1200, tag = "", limit = 60 }) {
  const tagParam = tag ? `?tags=${encodeURIComponent(tag)}` : "";
  const res = await fetch(`https://codeforces.com/api/problemset.problems${tagParam}`, {
    signal: AbortSignal.timeout(15000),
  });
  if (!res.ok) throw new Error(`Codeforces API returned ${res.status}`);
  const payload = await res.json();
  if (payload.status !== "OK") throw new Error(payload.comment || "Codeforces API failed");

  const statsMap = new Map();
  for (const st of payload.result.problemStatistics || []) {
    statsMap.set(`${st.contestId}${st.index}`, st.solvedCount || 0);
  }

  const filtered = (payload.result.problems || [])
    .filter((p) => p.rating && p.rating >= minRating && p.rating <= maxRating && p.contestId && p.index)
    .map((p) => ({
      ...p,
      solvedCount: statsMap.get(`${p.contestId}${p.index}`) || 0,
    }))
    // Most solved popular problems first
    .sort((a, b) => b.solvedCount - a.solvedCount)
    .slice(0, limit);

  const problems = filtered.map((p, idx) => {
    let diff = "Medium";
    if (p.rating < 1200) diff = "Easy";
    else if (p.rating >= 1700) diff = "Hard";

    return normalizeExternalProblem({
      title: `${p.name} (*${p.rating})`,
      topic: p.tags?.[0] || `Rating ${p.rating}`,
      difficulty: diff,
      link: `https://codeforces.com/problemset/problem/${p.contestId}/${p.index}`,
      platform: "CF",
      sheetId: `cf-${minRating}-${maxRating}`,
      index: idx,
    });
  });

  return {
    name: `Codeforces ${minRating}–${maxRating}${tag ? ` (${tag})` : ""}`,
    sourceUrl: "https://codeforces.com/problemset",
    problems,
  };
}

/**
 * Get normalized sheet metadata + problems by built-in sheetId
 */
export async function getSheetProblems(sheetId, { forceRefresh = false } = {}) {
  const meta = BUILTIN_SHEETS_CATALOG.find((s) => s.id === sheetId);
  if (!meta) return null;

  if (sheetId === "all") {
    const problems = curatedQuestions.map((q) => ({
      id: q.id,
      problemKey: buildProblemKey({ link: q.link, title: q.title, sheetId: "all", index: q.id }),
      curatedId: q.id,
      title: q.title,
      topic: q.topic,
      difficulty: q.difficulty,
      platform: q.platform,
      link: q.link,
      editorialLink: null,
      videoLink: null,
    }));
    return { meta, problems, cached: false };
  }

  const cachedEntry = sheetCache.get(sheetId);
  if (!forceRefresh && cachedEntry && Date.now() - cachedEntry.fetchedAt < CACHE_TTL_MS) {
    return {
      meta: { ...meta, approxCount: cachedEntry.problems.length },
      problems: cachedEntry.problems,
      cached: true,
      fetchedAt: cachedEntry.fetchedAt,
    };
  }

  try {
    let problems = [];
    if (sheetId.startsWith("striver-")) {
      problems = await fetchStriverSheet(sheetId);
    } else if (sheetId.startsWith("neetcode-") || sheetId === "blind-75") {
      problems = await fetchNeetCodeSheet(sheetId, forceRefresh);
    } else if (sheetId === "lc-top-interview-150") {
      const res = await fetchLeetCodeStudyPlan("top-interview-150");
      problems = res.problems;
    } else if (sheetId === "lc-75") {
      const res = await fetchLeetCodeStudyPlan("leetcode-75");
      problems = res.problems;
    }

    sheetCache.set(sheetId, { problems, fetchedAt: Date.now() });
    return {
      meta: { ...meta, approxCount: problems.length },
      problems,
      cached: false,
      fetchedAt: Date.now(),
    };
  } catch (err) {
    if (cachedEntry) {
      return {
        meta: { ...meta, approxCount: cachedEntry.problems.length },
        problems: cachedEntry.problems,
        cached: true,
        stale: true,
        warning: err.message,
      };
    }
    throw err;
  }
}

export { normalizeExternalProblem, buildProblemKey, detectPlatformFromUrl };
