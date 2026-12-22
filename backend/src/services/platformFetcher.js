/**
 * Platform Stats Fetcher Service
 *
 * Server-side logic to fetch stats from LeetCode, Codeforces, and GFG.
 * No CORS issues since these are server-to-server calls.
 */

// ─── Helpers ────────────────────────────────────────────────────────────

export function extractHandle(platform, rawInput) {
  let s = String(rawInput || "").trim();
  if (!s) return "";

  // Strip trailing slashes and query/hash params if user pasted a URL
  if (/^https?:\/\//i.test(s) || s.includes("/")) {
    s = s.split("?")[0].split("#")[0].replace(/\/+$/, "");
    const parts = s.split("/").filter(Boolean);
    if (parts.length > 0) {
      s = parts[parts.length - 1];
    }
  }
  return s.replace(/^@+/, "").trim();
}

function parseRawCalendar(rawCal) {
  const calendar = {};
  if (!rawCal) return calendar;

  let parsed = rawCal;
  if (typeof rawCal === "string") {
    try {
      parsed = JSON.parse(rawCal);
    } catch {
      return calendar;
    }
  }

  Object.entries(parsed).forEach(([timestamp, count]) => {
    const ts = parseInt(timestamp);
    if (isNaN(ts)) return;
    const date = new Date(ts * (ts < 9999999999 ? 1000 : 1));
    const dateStr = date.toISOString().split("T")[0];
    calendar[dateStr] = (calendar[dateStr] || 0) + count;
  });

  return calendar;
}

function seedRandom(str) {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return () => {
    const x = Math.sin(hash++) * 10000;
    return x - Math.floor(x);
  };
}

function generateSimulatedCalendar(total, username) {
  const calendar = {};
  if (total <= 0) return calendar;

  const rand = seedRandom(username || "gfg_user");
  const today = new Date();

  let remainingSubmissions = Math.round(total * 1.6);
  const activeDaysCount = Math.min(280, Math.max(5, Math.round(total / 1.8)));

  const dates = [];
  for (let i = 0; i < 365; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    dates.push(d.toISOString().split("T")[0]);
  }

  for (let i = 0; i < activeDaysCount; i++) {
    const dateIndex = Math.floor(rand() * dates.length);
    const dateStr = dates[dateIndex];
    const count = Math.min(remainingSubmissions, Math.floor(rand() * 5) + 1);
    if (count <= 0) break;
    calendar[dateStr] = (calendar[dateStr] || 0) + count;
    remainingSubmissions -= count;
  }

  if (remainingSubmissions > 0) {
    const keys = Object.keys(calendar);
    if (keys.length > 0) {
      for (let i = 0; i < remainingSubmissions; i++) {
        const randomKey = keys[Math.floor(rand() * keys.length)];
        calendar[randomKey] += 1;
      }
    }
  }

  return calendar;
}

// ─── LeetCode ───────────────────────────────────────────────────────────

async function fetchLeetCodeContests(username) {
  try {
    const lcQuery = `
      query userContestRankingInfo($username: String!) {
        userContestRanking(username: $username) {
          attendedContestsCount
          rating
          globalRanking
          totalParticipants
          topPercentage
        }
        userContestRankingHistory(username: $username) {
          attended
          rating
          ranking
          contest { title startTime }
        }
      }
    `;

    const res = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leetcode.com",
        Referer: "https://leetcode.com/",
      },
      body: JSON.stringify({ query: lcQuery, variables: { username } }),
      signal: AbortSignal.timeout(10000),
    });

    if (!res.ok) return { attendedCount: 0, currentRating: 0, globalRanking: 0, history: [] };

    const json = await res.json();
    if (json.errors || !json.data) return { attendedCount: 0, currentRating: 0, globalRanking: 0, history: [] };

    const contestInfo = json.data.userContestRanking;
    const historyData = json.data.userContestRankingHistory;

    if (!contestInfo) return { attendedCount: 0, currentRating: 0, globalRanking: 0, history: [] };

    const history = (historyData || [])
      .filter((h) => h.attended)
      .map((h) => ({
        name: h.contest.title,
        rating: Math.round(h.rating),
        rank: h.ranking,
        date: h.contest.startTime,
      }));

    return {
      attendedCount: contestInfo.attendedContestsCount || 0,
      currentRating: Math.round(contestInfo.rating) || 0,
      globalRanking: contestInfo.globalRanking || 0,
      history,
    };
  } catch {
    return { attendedCount: 0, currentRating: 0, globalRanking: 0, history: [] };
  }
}

async function fetchLeetCode(username) {
  const profileQuery = `
    query getUserProfile($username: String!) {
      matchedUser(username: $username) {
        submitStatsGlobal { acSubmissionNum { difficulty count } }
        profile { ranking }
        submissionCalendar
      }
    }
  `;

  const res = await fetch("https://leetcode.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://leetcode.com",
      Referer: "https://leetcode.com/",
    },
    body: JSON.stringify({ query: profileQuery, variables: { username } }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) throw new Error("LeetCode API error");

  const json = await res.json();
  if (json.errors || !json.data?.matchedUser) {
    throw new Error(`LeetCode user "${username}" not found`);
  }

  const user = json.data.matchedUser;
  const stats = user.submitStatsGlobal.acSubmissionNum;
  const getDiff = (d) => (stats.find((s) => s.difficulty === d) || {}).count || 0;

  const contestData = await fetchLeetCodeContests(username);

  return {
    platform: "leetcode",
    username,
    total: getDiff("All"),
    easy: getDiff("Easy"),
    medium: getDiff("Medium"),
    hard: getDiff("Hard"),
    ranking: user.profile?.ranking || 0,
    profileUrl: `https://leetcode.com/${username}`,
    calendar: parseRawCalendar(user.submissionCalendar),
    contestData,
  };
}

// ─── Codeforces ─────────────────────────────────────────────────────────

async function fetchCodeforcesContests(username) {
  try {
    const res = await fetch(`https://codeforces.com/api/user.rating?handle=${username}`, {
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return { attendedCount: 0, currentRating: 0, history: [] };
    const data = await res.json();
    if (data.status !== "OK" || !data.result) return { attendedCount: 0, currentRating: 0, history: [] };

    return {
      attendedCount: data.result.length,
      currentRating: data.result.length > 0 ? data.result[data.result.length - 1].newRating : 0,
      history: data.result.map((h) => ({
        date: h.ratingUpdateTimeSeconds,
        name: h.contestName,
        rating: h.newRating,
      })),
    };
  } catch {
    return { attendedCount: 0, currentRating: 0, history: [] };
  }
}

async function fetchCodeforces(username) {
  const infoRes = await fetch(`https://codeforces.com/api/user.info?handles=${username}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!infoRes.ok) throw new Error("Codeforces API unreachable");
  const infoData = await infoRes.json();

  if (infoData.status !== "OK") {
    throw new Error(infoData.comment || `Codeforces user "${username}" not found`);
  }

  const info = infoData.result[0];
  let uniqueSolved = 0, easy = 0, medium = 0, hard = 0;
  const calendar = {};

  try {
    const subRes = await fetch(
      `https://codeforces.com/api/user.status?handle=${username}&from=1&count=10000`,
      { signal: AbortSignal.timeout(12000) }
    );
    if (subRes.ok) {
      const subData = await subRes.json();
      if (subData.status === "OK") {
        const solvedSet = new Set();
        subData.result.forEach((s) => {
          if (s.creationTimeSeconds) {
            const date = new Date(s.creationTimeSeconds * 1000);
            calendar[date.toISOString().split("T")[0]] =
              (calendar[date.toISOString().split("T")[0]] || 0) + 1;
          }
          if (s.verdict === "OK") {
            const key = `${s.problem.contestId}-${s.problem.index}`;
            if (!solvedSet.has(key)) {
              solvedSet.add(key);
              const rating = s.problem.rating || 0;
              if (rating === 0 || rating < 1200) easy++;
              else if (rating >= 1200 && rating <= 1600) medium++;
              else hard++;
            }
          }
        });
        uniqueSolved = solvedSet.size;
      }
    }
  } catch {}

  const contestData = await fetchCodeforcesContests(username);

  return {
    platform: "codeforces",
    username: info.handle,
    total: uniqueSolved,
    easy,
    medium,
    hard,
    rating: info.rating || 0,
    maxRating: info.maxRating || 0,
    rank: info.rank || "Unrated",
    maxRank: info.maxRank || "Unrated",
    avatar: info.avatar || info.titlePhoto,
    profileUrl: `https://codeforces.com/profile/${info.handle}`,
    calendar,
    contestData,
  };
}

// ─── GeeksforGeeks ──────────────────────────────────────────────────────

async function fetchGFG(username) {
  const apiUrls = [
    `https://gfgstatscard.vercel.app/${username}?raw=true`,
    `https://geeks-for-geeks-stats-api.vercel.app/?raw=y&userName=${username}`,
  ];

  const parseGFGData = (data) => {
    if (!data || typeof data !== "object" || data.error) return null;

    let easy = 0, medium = 0, hard = 0, total = 0, score = 0;

    if (data.info) {
      const ss = data.solvedStats || {};
      easy = (ss.easy?.count || 0) + (ss.basic?.count || 0) + (ss.school?.count || 0);
      medium = ss.medium?.count || 0;
      hard = ss.hard?.count || 0;
      total = data.info.totalProblemsSolved || (easy + medium + hard);
      score = data.info.codingScore || data.info.total_score || 0;
    } else {
      easy = Number(data.Easy || 0) + Number(data.Basic || 0) + Number(data.School || 0);
      medium = Number(data.Medium || 0);
      hard = Number(data.Hard || 0);
      total = Number(data.total_problems_solved ?? data.totalProblemsSolved ?? (easy + medium + hard));
      score = Number(data.total_score ?? data.codingScore ?? data.score ?? 0);
    }

    if (total === 0 && easy === 0 && medium === 0 && hard === 0) return null;

    return {
      platform: "gfg",
      username,
      total,
      easy,
      medium,
      hard,
      score,
      profileUrl: `https://www.geeksforgeeks.org/user/${username}`,
      calendar: generateSimulatedCalendar(total, username),
    };
  };

  for (const url of apiUrls) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
      if (!res.ok) continue;
      const data = await res.json();
      const parsed = parseGFGData(data);
      if (parsed) return parsed;
    } catch {}
  }

  throw new Error(`GFG user "${username}" not found or profile is private.`);
}

// ─── Main export ────────────────────────────────────────────────────────

/**
 * Fetch stats for a given platform and username.
 * @param {"leetcode"|"codeforces"|"gfg"} platform
 * @param {string} username
 * @returns {Promise<object>} Platform-specific stats object
 */
export async function fetchLeetCodeRecentAc(username, limit = 20) {
  const cleanUser = extractHandle("leetcode", username);
  if (!cleanUser) return [];

  const q = `
    query getRecentAc($username: String!, $limit: Int!) {
      recentAcSubmissionList(username: $username, limit: $limit) {
        id
        title
        titleSlug
        timestamp
      }
    }
  `;

  try {
    const res = await fetch("https://leetcode.com/graphql", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Origin: "https://leetcode.com",
        Referer: "https://leetcode.com/",
      },
      body: JSON.stringify({ query: q, variables: { username: cleanUser, limit } }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) return [];
    const json = await res.json();
    return json?.data?.recentAcSubmissionList || [];
  } catch {
    return [];
  }
}

export async function fetchLeetCodeIntelligence(username) {
  const intelQuery = `
    query getUserIntelligence($username: String!) {
      matchedUser(username: $username) {
        username
        profile { ranking }
        submitStats {
          acSubmissionNum { difficulty count submissions }
          totalSubmissionNum { difficulty count submissions }
        }
        tagProblemCounts {
          fundamental { tagName tagSlug problemsSolved }
          intermediate { tagName tagSlug problemsSolved }
          advanced { tagName tagSlug problemsSolved }
        }
      }
      recentAcSubmissionList(username: $username, limit: 20) {
        id
        title
        titleSlug
        timestamp
      }
    }
  `;

  const res = await fetch("https://leetcode.com/graphql", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "https://leetcode.com",
      Referer: "https://leetcode.com/",
    },
    body: JSON.stringify({ query: intelQuery, variables: { username } }),
    signal: AbortSignal.timeout(12000),
  });

  if (!res.ok) throw new Error("LeetCode GraphQL API error");
  const json = await res.json();
  const matched = json?.data?.matchedUser;
  if (!matched) {
    throw new Error(`LeetCode user "${username}" not found`);
  }

  const acList = matched.submitStats?.acSubmissionNum || [];
  const totalList = matched.submitStats?.totalSubmissionNum || [];

  const getDiffMetrics = (diff) => {
    const ac = acList.find((x) => x.difficulty === diff) || {};
    const tot = totalList.find((x) => x.difficulty === diff) || {};
    const acCount = Number(ac.count) || 0;
    const acSub = Number(ac.submissions) || 0;
    const totalSub = Number(tot.submissions) || 0;
    const acceptanceRate = totalSub > 0 ? Math.round((acSub / totalSub) * 1000) / 10 : null;
    return { acCount, acSub, totalSub, acceptanceRate };
  };

  const tpc = matched.tagProblemCounts || {};
  const tagCounts = [
    ...(tpc.fundamental || []).map((t) => ({ ...t, level: "fundamental" })),
    ...(tpc.intermediate || []).map((t) => ({ ...t, level: "intermediate" })),
    ...(tpc.advanced || []).map((t) => ({ ...t, level: "advanced" })),
  ];

  const allStats = getDiffMetrics("All");
  const easyStats = getDiffMetrics("Easy");
  const mediumStats = getDiffMetrics("Medium");
  const hardStats = getDiffMetrics("Hard");

  return {
    username: matched.username || username,
    ranking: matched.profile?.ranking || 0,
    total: allStats.acCount,
    easy: easyStats.acCount,
    medium: mediumStats.acCount,
    hard: hardStats.acCount,
    submissionStats: {
      all: allStats,
      easy: easyStats,
      medium: mediumStats,
      hard: hardStats,
    },
    tagCounts,
    recentAcList: json?.data?.recentAcSubmissionList || [],
  };
}

/**
 * Fetch full solved problem list (slugs & titles) from GeeksforGeeks public submissions API.
 */
export async function fetchGFGSolvedProblems(rawUsername) {
  const username = extractHandle("gfg", rawUsername);
  if (!username) return [];

  try {
    const res = await fetch("https://practiceapi.geeksforgeeks.org/api/v1/user/problems/submissions/", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0",
      },
      body: JSON.stringify({ handle: username, requestType: "", year: "", month: "" }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) return [];
    const data = await res.json();
    const result = data?.result;
    if (!result || typeof result !== "object") return [];

    const list = [];
    for (const [diffKey, items] of Object.entries(result)) {
      if (!items || typeof items !== "object") continue;
      let difficulty = "Medium";
      const d = diffKey.toLowerCase();
      if (d === "easy" || d === "basic" || d === "school") difficulty = "Easy";
      else if (d === "hard") difficulty = "Hard";

      for (const item of Object.values(items)) {
        if (!item?.slug) continue;
        list.push({
          slug: String(item.slug).toLowerCase().trim(),
          title: String(item.pname || item.slug).trim(),
          difficulty,
          url: `https://www.geeksforgeeks.org/problems/${item.slug}/`,
          solvedAt: item.user_subtime || null,
        });
      }
    }
    return list;
  } catch {
    return [];
  }
}

/**
 * Fetch all solved Codeforces problems (contestId + index + name) for a handle.
 */
export async function fetchCodeforcesSolvedProblems(rawUsername) {
  const username = extractHandle("codeforces", rawUsername);
  if (!username) return [];

  try {
    const res = await fetch(
      `https://codeforces.com/api/user.status?handle=${encodeURIComponent(username)}&from=1&count=10000`,
      { signal: AbortSignal.timeout(15000) }
    );
    if (!res.ok) return [];
    const data = await res.json();
    if (data.status !== "OK" || !Array.isArray(data.result)) return [];

    const seen = new Set();
    const list = [];
    for (const sub of data.result) {
      if (sub.verdict !== "OK" || !sub.problem?.contestId || !sub.problem?.index) continue;
      const key = `cf:${sub.problem.contestId}${String(sub.problem.index).toLowerCase()}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const rating = sub.problem.rating || 0;
      const difficulty = rating > 0 && rating < 1200 ? "Easy" : rating >= 1700 ? "Hard" : "Medium";

      list.push({
        key,
        title: String(sub.problem.name || key).trim(),
        difficulty,
        url: `https://codeforces.com/problemset/problem/${sub.problem.contestId}/${sub.problem.index}`,
      });
    }
    return list;
  } catch {
    return [];
  }
}

export async function fetchPlatformStats(platform, rawUsername) {
  const username = extractHandle(platform, rawUsername);
  if (!username) {
    throw new Error(`Invalid ${platform} username`);
  }
  switch (platform) {
    case "leetcode":
      return await fetchLeetCode(username);
    case "codeforces":
      return await fetchCodeforces(username);
    case "gfg":
      return await fetchGFG(username);
    default:
      throw new Error(`Unknown platform: ${platform}`);
  }
}
