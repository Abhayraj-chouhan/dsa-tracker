/**
 * Platform-to-Sheet Auto-Sync Service
 *
 * Fetches real solved problems from connected LeetCode (recent 20 ACs),
 * GeeksforGeeks (full solved problem list), Codeforces (all OK verdicts),
 * and logged_submissions, then marks matching problems in user_progress
 * and sheet_progress across all sheets.
 */

import { query } from "../db.js";
import { curatedQuestions, findCuratedProblemId } from "../data/curatedProblems.js";
import { BUILTIN_SHEETS_CATALOG, getSheetProblems } from "./sheetFetcher.js";
import {
  fetchGFGSolvedProblems,
  fetchLeetCodeRecentAc,
  fetchCodeforcesSolvedProblems,
} from "./platformFetcher.js";

// Canonical DSA title aliases mapping equivalent GFG <-> LeetCode <-> Striver titles
const TITLE_ALIASES = {
  twosumpairwithgivensum: ["twosum"],
  largestinarray: ["largestelementinanarray"],
  secondlargest: ["secondlargestelementinanarraywithoutsorting", "secondlargestelementinanarray"],
  moveallzeroestoend: ["movezeroes", "movezeroestoend"],
  sortllinkedlistof0s1sand2s: ["sortallof0s1sand2s", "sortalinkedlistof0s1sand2s", "sortcolors"],
  sortlinkedlistof0s1sand2s: ["sortallof0s1sand2s", "sortalinkedlistof0s1sand2s"],
  allocateminimumpages: ["allocateminimumnumberofpages"],
  rowwithmax1sinrowwisesorted: ["findtherowwithmaximumnumberof1s"],
  firstandlastinsorted: ["findfirstandlastpositionofelementinsortedarray", "findthefirstorlastoccurrenceofagivennumberinasortedarray"],
  subarrayswithsumk: ["subarraysumequalsk", "countsubarrayswithgivensum"],
  ratinmaze: ["ratinamaze"],
  sortstack: ["sortastack"],
  celebrityproblem: ["thecelebrityproblem"],
  heightofbinarytree: ["heightofabinarytree", "maximumdepthofbinarytree"],
  balancedtreecheck: ["balancedbinarytree", "checkifthebinarytreeisheightbalanced"],
  identicaltrees: ["sametree", "checkiftwotreesareidentical"],
  rightviewofbinarytree: ["binarytreerightsideview", "rightleftviewofbinarytree"],
  leftviewofbinarytree: ["leftviewofbinarytree", "rightleftviewofbinarytree"],
  verticaltreetraversal: ["verticalordertraversal", "verticalordertraversalofabinarytree", "verticalordertraversalofbinarytree"],
  zigzagtreetraversal: ["zigzaglevelordertraversal", "zigzagtraversalofbinarytree"],
  treeboundarytraversal: ["boundarytraversalofbinarytree"],
  roottolafpaths: ["roottonodepathinbinarytree"],
  roottoleafpaths: ["roottonodepathinbinarytree"],
  queueusingstack: ["implementqueueusingstacks", "implementqueueusingstack"],
  stackusingqueue: ["implementstackusingqueues", "implementstackusingqueue"],
  floydwarshall: ["floydwarshallalgorithm"],
  bellmanford: ["bellmanfordalgorithm"],
  kruskalsalgorithm: ["kruskalsminimumspanningtreealgorithm"],
  minimumspanningtree: ["primsminimumspanningtree", "mstusingprims"],
  "01knapsackproblem": ["01knapsack"],
  squareroot: ["sqrtx", "findsquarerootofanumberinlogn"],
  dfsofgraph: ["dfs"],
  bfsofgraph: ["bfs"],
  partitionswithgivendifference: ["countpartitionswithgivendifference"],
  partitioninto2subsetswithminsumdiff: ["partitionsetinto2subsetswithminabsolutesumdiff"],
  streamfirstnonrepeating: ["firstnonrepeatingcharacterinastream"],
  longestsubstringwithkuniques: ["longestsubstringwithatmostkdistinctcharacters"],
  minimuminbst: ["minmaxinbst"],
  add1toalinkedlistnumber: ["add1toanumberrepresentedbyll"],
  countsubarrayswithsumk: ["subarraysumequalsk"],
  implementstackusingarray: ["implementstackusingarrays"],
  painterspartitionproblem: ["painterspartition"],
  nthrootofm: ["findthenthrootofanumberusingbinarysearch", "findnthrootofanumber"],
  countoccurrencesinsorted: ["countoccurrencesofanumberinasortedarraywithduplicates"],
  shortestpathinundirectedgraph: ["shortestpathinugwithunitweights", "shortestpathinundirectedgraphwithunitweights"],
  predecessorandsuccessorlbst: ["findtheinorderpredecessorsuccessorofagivenkeyinbst", "inordersuccessorandpredecessorinbst"],
  predecessorandsuccessorlinbst: ["findtheinorderpredecessorsuccessorofagivenkeyinbst"],
  predecessorandsuccessorinbst: ["findtheinorderpredecessorsuccessorofagivenkeyinbst"],
  peakinarray: ["findpeakelement"],
  binarytreerepresentation: ["binarytreerepresentationinc"],
  floorinbst: ["floorinabst"],
  ceilinbst: ["ceilinabst"],
  floorinsortedarray: ["floorceilinsortedarray"],
  directedgraphcycle: ["detectacycleindirectedgraph", "detectcycleinadirectedgraph", "detectacycleinadirectedgraphusingdfs"],
  undirectedgraphcycle: ["detectacycleinanundirectedgraph", "detectcycleinanundirectedgraph", "detectacycleinundirectedgraphusingbfs", "detectacycleinundirectedgraphusingdfs"],
  topologicalsort: ["topologicalsortdfs", "kahnsalgorithm"],
  maxrectangle: ["maximalrectangle"],
};

function cleanTitleVariants(title) {
  const raw = String(title || "")
    .toLowerCase()
    .replace(/^\d+\.\s*/, "")
    .replace(/\bllinked\b/g, "linked")
    .trim();

  const variants = new Set();
  const addNorm = (s) => {
    const n = s.replace(/[^a-z0-9]/g, "");
    if (n && n.length >= 3) variants.add(n);
  };

  addNorm(raw);
  // Without parenthetical notes like "(DP - 18)", "(Kadane's)", "(Iterative)"
  const noParens = raw.replace(/\([^)]*\)/g, "").trim();
  addNorm(noParens);
  // Without trailing " - ..." subtitle
  const noDash = noParens.split(/\s+-\s+/)[0].trim();
  addNorm(noDash);

  // Add canonical alias expansions
  for (const v of [...variants]) {
    if (TITLE_ALIASES[v]) {
      TITLE_ALIASES[v].forEach((a) => variants.add(a));
    }
  }

  return [...variants];
}

export async function computePerSheetCounts(userId, sheetsCatalog) {
  const [progRes, sheetRes, customRes] = await Promise.all([
    query("SELECT problem_id FROM user_progress WHERE user_id = $1", [userId]),
    query("SELECT problem_key FROM sheet_progress WHERE user_id = $1", [userId]),
    query("SELECT sheet_id, problems_json FROM custom_sheets WHERE user_id = $1", [userId]),
  ]);

  const solvedCuratedSet = new Set(progRes.rows.map((r) => r.problem_id));
  const solvedKeySet = new Set(sheetRes.rows.map((r) => r.problem_key));
  const customMap = new Map();
  customRes.rows.forEach((r) => {
    if (Array.isArray(r.problems_json)) customMap.set(r.sheet_id, r.problems_json);
  });

  const counts = {};
  await Promise.allSettled(
    sheetsCatalog.map(async (s) => {
      let problems = [];
      if (s.isCustom) {
        problems = customMap.get(s.id) || [];
      } else {
        const res = await getSheetProblems(s.id);
        problems = res?.problems || [];
      }
      const solvedCount = problems.filter(
        (q) => (q.curatedId && solvedCuratedSet.has(q.curatedId)) || (q.problemKey && solvedKeySet.has(q.problemKey))
      ).length;
      counts[s.id] = { total: problems.length, solved: solvedCount };
    })
  );

  return counts;
}

async function applySolvedItemsToUserSheets(userId, solvedItems) {
  const solvedKeySet = new Set();
  const solvedSlugSet = new Set();
  const solvedNormTitleSet = new Set();
  const newlyMatchedCuratedIds = new Set();

  for (const item of solvedItems) {
    if (item.key) solvedKeySet.add(item.key.toLowerCase());
    if (item.slug) solvedSlugSet.add(item.slug.toLowerCase());
    const variants = cleanTitleVariants(item.title);
    for (const v of variants) solvedNormTitleSet.add(v);

    const curatedId = findCuratedProblemId({
      problemSlug: item.slug,
      title: item.title,
      url: item.url,
    });
    if (curatedId) {
      newlyMatchedCuratedIds.add(curatedId);
    } else if (variants.length > 0) {
      for (const q of curatedQuestions) {
        const qVars = cleanTitleVariants(q.title);
        if (qVars.some((qv) => variants.includes(qv))) {
          newlyMatchedCuratedIds.add(q.id);
        }
      }
    }
  }

  let addedCurated = 0;
  for (const pId of newlyMatchedCuratedIds) {
    const ins = await query(
      `INSERT INTO user_progress (user_id, problem_id)
       VALUES ($1, $2)
       ON CONFLICT (user_id, problem_id) DO NOTHING
       RETURNING id`,
      [userId, pId]
    );
    if (ins.rowCount > 0) addedCurated++;
  }

  const externalSheetIds = BUILTIN_SHEETS_CATALOG.filter((s) => s.id !== "all").map((s) => s.id);
  const sheetResults = await Promise.allSettled(
    externalSheetIds.map((id) => getSheetProblems(id))
  );

  const customRes = await query(
    "SELECT sheet_id, problems_json FROM custom_sheets WHERE user_id = $1",
    [userId]
  );

  const allSheetProblems = [];
  for (const res of sheetResults) {
    if (res.status === "fulfilled" && res.value?.problems) {
      allSheetProblems.push(...res.value.problems);
    }
  }
  for (const row of customRes.rows) {
    if (Array.isArray(row.problems_json)) {
      allSheetProblems.push(...row.problems_json);
    }
  }

  const existingProgRes = await query(
    "SELECT problem_id FROM user_progress WHERE user_id = $1",
    [userId]
  );
  const allSolvedCuratedIds = new Set(existingProgRes.rows.map((r) => r.problem_id));
  for (const q of curatedQuestions) {
    if (allSolvedCuratedIds.has(q.id)) {
      for (const v of cleanTitleVariants(q.title)) {
        solvedNormTitleSet.add(v);
      }
    }
  }

  const existingSheetRes = await query(
    "SELECT problem_key FROM sheet_progress WHERE user_id = $1",
    [userId]
  );
  const existingSheetKeys = new Set(existingSheetRes.rows.map((r) => r.problem_key));

  let addedSheet = 0;
  const seenInsertKeys = new Set();

  for (const p of allSheetProblems) {
    if (!p?.problemKey) continue;

    const rawSlug = p.problemKey.includes(":") ? p.problemKey.split(":")[1] : "";
    const pVariants = cleanTitleVariants(p.title);

    const isMatch =
      solvedKeySet.has(p.problemKey.toLowerCase()) ||
      (rawSlug && solvedSlugSet.has(rawSlug.toLowerCase())) ||
      pVariants.some((v) => solvedNormTitleSet.has(v));

    if (!isMatch) continue;

    if (p.curatedId) {
      if (!allSolvedCuratedIds.has(p.curatedId)) {
        const ins = await query(
          `INSERT INTO user_progress (user_id, problem_id)
           VALUES ($1, $2)
           ON CONFLICT (user_id, problem_id) DO NOTHING
           RETURNING id`,
          [userId, p.curatedId]
        );
        if (ins.rowCount > 0) {
          addedCurated++;
          allSolvedCuratedIds.add(p.curatedId);
        }
      }
      continue;
    }

    if (existingSheetKeys.has(p.problemKey) || seenInsertKeys.has(p.problemKey)) continue;

    seenInsertKeys.add(p.problemKey);
    const ins = await query(
      `INSERT INTO sheet_progress (user_id, problem_key, title, platform, difficulty, topic, problem_url)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (user_id, problem_key) DO NOTHING
       RETURNING id`,
      [userId, p.problemKey, p.title, p.platform || "LC", p.difficulty || "Medium", p.topic || "General", p.link || null]
    );
    if (ins.rowCount > 0) {
      addedSheet++;
      existingSheetKeys.add(p.problemKey);
    }
  }

  const sheetCounts = await computePerSheetCounts(
    userId,
    [
      ...BUILTIN_SHEETS_CATALOG,
      ...customRes.rows.map((r) => ({ id: r.sheet_id, isCustom: true })),
    ]
  );

  return {
    addedCurated,
    addedSheet,
    sheetCounts,
    solvedIds: [...allSolvedCuratedIds],
    solvedKeys: [...existingSheetKeys],
  };
}

export async function syncPlatformSolvedToSheets(userId) {
  const connRes = await query(
    "SELECT platform, username FROM platform_connections WHERE user_id = $1",
    [userId]
  );
  const connections = {};
  connRes.rows.forEach((r) => {
    connections[r.platform] = r.username;
  });

  const [gfgList, lcRecentList, cfList, loggedRes] = await Promise.all([
    connections.gfg ? fetchGFGSolvedProblems(connections.gfg) : Promise.resolve([]),
    connections.leetcode ? fetchLeetCodeRecentAc(connections.leetcode, 20) : Promise.resolve([]),
    connections.codeforces ? fetchCodeforcesSolvedProblems(connections.codeforces) : Promise.resolve([]),
    query(
      "SELECT platform, problem_slug, title, problem_url FROM logged_submissions WHERE user_id = $1",
      [userId]
    ).catch(() => ({ rows: [] })),
  ]);

  const solvedItems = [];

  for (const item of gfgList) {
    solvedItems.push({
      key: `gfg:${item.slug}`,
      slug: item.slug,
      title: item.title,
      url: item.url,
    });
  }

  for (const ac of lcRecentList) {
    const slug = String(ac.titleSlug || "").toLowerCase();
    solvedItems.push({
      key: slug ? `lc:${slug}` : null,
      slug,
      title: ac.title,
      url: slug ? `https://leetcode.com/problems/${slug}/` : null,
    });
  }

  for (const cf of cfList) {
    solvedItems.push({
      key: cf.key,
      slug: cf.key.replace(/^cf:/, ""),
      title: cf.title,
      url: cf.url,
    });
  }

  for (const row of loggedRes.rows) {
    const pLower = String(row.platform || "").toLowerCase();
    const prefix = pLower.includes("gfg") || pLower.includes("geeks") ? "gfg" : pLower.includes("codeforces") ? "cf" : "lc";
    const slug = String(row.problem_slug || "").toLowerCase();
    solvedItems.push({
      key: slug ? `${prefix}:${slug}` : null,
      slug,
      title: row.title,
      url: row.problem_url,
    });
  }

  const applied = await applySolvedItemsToUserSheets(userId, solvedItems);

  return {
    success: true,
    ...applied,
    sources: {
      leetcodeConnected: Boolean(connections.leetcode),
      leetcodeUsername: connections.leetcode || null,
      lcRecentFetched: lcRecentList.length,
      gfgConnected: Boolean(connections.gfg),
      gfgUsername: connections.gfg || null,
      gfgFetched: gfgList.length,
      cfConnected: Boolean(connections.codeforces),
      cfFetched: cfList.length,
    },
  };
}

/**
 * Sync ALL historical LeetCode solved problems using either:
 * 1) One-time LEETCODE_SESSION cookie (never stored or logged)
 * 2) Pasted JSON array / newline list of solved LeetCode slugs or URLs
 */
export async function syncAllLeetCodeSolved(userId, { sessionCookie, rawSlugsOrJson }) {
  const solvedItems = [];

  if (sessionCookie && sessionCookie.trim()) {
    const cleanCookie = sessionCookie.trim().replace(/^LEETCODE_SESSION=/i, "");
    const res = await fetch("https://leetcode.com/api/problems/all/", {
      headers: {
        Cookie: `LEETCODE_SESSION=${cleanCookie}`,
        Origin: "https://leetcode.com",
        Referer: "https://leetcode.com/",
        "User-Agent": "Mozilla/5.0",
      },
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      throw new Error(`LeetCode rejected session cookie (${res.status}). Verify LEETCODE_SESSION is valid.`);
    }

    const data = await res.json();
    const acPairs = (data?.stat_status_pairs || []).filter((p) => p.status === "ac");
    if (acPairs.length === 0) {
      throw new Error("No solved LeetCode problems found for that session (cookie may be expired).");
    }

    for (const p of acPairs) {
      const slug = p.stat?.question__title_slug;
      const title = p.stat?.question__title;
      if (slug) {
        solvedItems.push({
          key: `lc:${slug.toLowerCase()}`,
          slug: slug.toLowerCase(),
          title: title || slug,
          url: `https://leetcode.com/problems/${slug}/`,
        });
      }
    }
  } else if (rawSlugsOrJson && rawSlugsOrJson.trim()) {
    const trimmed = rawSlugsOrJson.trim();
    let entries = [];
    if (trimmed.startsWith("[")) {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) entries = parsed;
    } else {
      entries = trimmed.split(/[\r\n,]+/).map((s) => s.trim()).filter(Boolean);
    }

    for (const entry of entries) {
      let slug = String(entry || "").trim();
      const urlMatch = slug.match(/leetcode\.com\/problems\/([^/?#]+)/i);
      if (urlMatch) slug = urlMatch[1];
      slug = slug.replace(/^\/+|\/+$/g, "").toLowerCase();
      if (!slug) continue;
      solvedItems.push({
        key: `lc:${slug}`,
        slug,
        title: slug.replace(/-/g, " "),
        url: `https://leetcode.com/problems/${slug}/`,
      });
    }
  } else {
    throw new Error("Provide either a LEETCODE_SESSION cookie or exported solved slugs.");
  }

  const applied = await applySolvedItemsToUserSheets(userId, solvedItems);
  return {
    success: true,
    leetcodeTotalParsed: solvedItems.length,
    ...applied,
  };
}
