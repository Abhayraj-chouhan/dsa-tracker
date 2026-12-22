/**
 * Gemini AI Advisor Service
 *
 * Calls Google Gemini REST API using process.env.GEMINI_API_KEY (server-side only)
 * to explain weak DSA topics, provide personalized coaching recommendations,
 * and generate a 7-day improvement plan strictly grounded in real user analytics.
 *
 * Falls back cleanly to a deterministic statistical plan when GEMINI_API_KEY
 * is not configured or unreachable, never fabricating user statistics.
 */

function buildDeterministicFallbackReport(snapshot, aiStatus, aiNote = null) {
  const { overview, difficultySummary, strongTopics, weakTopics, recommendedProblems } = snapshot;

  const lc = difficultySummary.leetcode;
  const gfg = difficultySummary.gfg;

  let executiveSummary = "";
  if (!snapshot.hasAnyData) {
    executiveSummary =
      "No solved problems or linked LeetCode/GeeksforGeeks data were found yet. Connect your LeetCode or GFG handle in Linked Profiles or start solving foundational Arrays and Strings problems to generate deeper proficiency insights.";
  } else {
    const strongNames = strongTopics.slice(0, 3).map((t) => `${t.topic} (${t.proficiencyScore}/100)`).join(", ");
    const weakNames = weakTopics.slice(0, 3).map((t) => `${t.topic} (${t.proficiencyScore}/100)`).join(", ");
    const parts = [
      `Your current overall DSA readiness score is ${overview.overallReadiness}/100 across 17 core topics.`,
    ];
    if (strongNames) parts.push(`Strongest areas: ${strongNames}.`);
    if (weakNames) parts.push(`Primary focus areas for growth: ${weakNames}.`);
    if (lc?.acceptanceRates?.all != null) {
      parts.push(`Your LeetCode submission acceptance rate is ${lc.acceptanceRates.all}% (${lc.total} solved).`);
    }
    if (gfg) {
      parts.push(`GeeksforGeeks total solved: ${gfg.total} (Coding Score: ${gfg.score}).`);
    }
    executiveSummary = parts.join(" ");
  }

  const weaknessExplanations = weakTopics.slice(0, 4).map((wt) => {
    const diagnosis =
      wt.totalEvidence === 0
        ? `No recorded solves in ${wt.topic} yet (0/${wt.curatedTotal} curated problems).`
        : `${wt.topic} proficiency is ${wt.proficiencyScore}/100 with ${wt.curatedSolved}/${wt.curatedTotal} curated and ${wt.lcTagSolved} LeetCode tag solves.`;
    const rootCause =
      wt.hardSolved === 0 && wt.mediumSolved <= 1
        ? `Limited exposure to Medium/Hard ${wt.topic} problem patterns reduces readiness for interview variations.`
        : `More consistent pattern repetition and timed practice are needed to move ${wt.topic} above 70/100.`;
    return {
      topic: wt.topic,
      diagnosis,
      rootCause,
      focusPattern: `Solve 2–3 structured ${wt.topic} problems starting from core fundamentals and trace edge cases before coding.`,
    };
  });

  const recommendations = [];
  if (weakTopics[0]) {
    recommendations.push(
      `Prioritize ${weakTopics[0].topic} (${weakTopics[0].proficiencyScore}/100) this week—completing the recommended Easy/Medium problems will build foundational coverage.`
    );
  }
  if (lc?.acceptanceRates?.hard != null && lc.acceptanceRates.hard < 45) {
    recommendations.push(
      `Your LeetCode Hard acceptance rate is ${lc.acceptanceRates.hard}%—write brute-force complexity checks and dry-run edge cases before submitting.`
    );
  } else if (lc && lc.medium + lc.hard < lc.easy) {
    recommendations.push(
      `Shift practice ratio toward Medium problems (currently ${lc.easy} Easy vs ${lc.medium} Medium on LeetCode) to match technical interview difficulty.`
    );
  }
  if (!snapshot.connectedProfiles.leetcode || !snapshot.connectedProfiles.gfg) {
    recommendations.push(
      "Link both your LeetCode and GeeksforGeeks handles in Linked Profiles so topic depth and acceptance stats stay synchronized."
    );
  }
  if (recommendations.length < 3) {
    recommendations.push(
      "Revisit missed problems after 48 hours without looking at hints to solidify pattern recognition."
    );
  }

  // Build 7-day plan directly from weakTopics & real recommendedProblems
  const planTopics = weakTopics.length > 0 ? weakTopics : snapshot.topicAnalysis.slice(0, 5);
  const sevenDayPlan = Array.from({ length: 7 }, (_, i) => {
    const dayNum = i + 1;
    if (dayNum === 7) {
      const reviewProbs = recommendedProblems.slice(0, 2);
      return {
        day: 7,
        title: "Timed Review & Weak-Topic Consolidation",
        focusTopic: "Mixed Review",
        goal: "Re-solve the toughest problems from Days 1–6 under a 45-minute timer without hints.",
        tasks: [
          "Review notes and failure patterns from Days 1–6",
          "Re-implement 2 previously challenging problems from scratch",
          "Re-run AI DSA Intelligence to verify updated proficiency scores",
        ],
        problemTitles: reviewProbs.map((p) => p.title),
      };
    }

    const wt = planTopics[(dayNum - 1) % planTopics.length];
    const dayProbs = recommendedProblems
      .filter((p) => p.topic === wt.topic)
      .slice(0, 2);
    const fallbackProbs =
      dayProbs.length > 0
        ? dayProbs
        : recommendedProblems.slice((dayNum - 1) * 1, (dayNum - 1) * 1 + 2);

    return {
      day: dayNum,
      title: `${wt.topic} Core Mastery`,
      focusTopic: wt.topic,
      goal: `Raise ${wt.topic} proficiency from ${wt.proficiencyScore}/100 by mastering foundational patterns.`,
      tasks: [
        `Review key templates and time/space complexity trade-offs for ${wt.topic}`,
        ...fallbackProbs.map((p) => `Solve "${p.title}" (${p.difficulty}) and analyze edge cases`),
      ],
      problemTitles: fallbackProbs.map((p) => p.title),
    };
  });

  return {
    aiPowered: false,
    aiStatus,
    aiModel: null,
    aiNote,
    executiveSummary,
    weaknessExplanations,
    recommendations,
    sevenDayPlan,
  };
}

export function getGeminiApiKey() {
  const candidates = [process.env.GEMINI_API_KEY, process.env.GOOGLE_API_KEY];
  for (const candidate of candidates) {
    const raw = String(candidate || "").trim();
    if (raw && raw !== "your-gemini-api-key" && raw !== "your-google-api-key") {
      return raw;
    }
  }
  return "";
}

export async function generateGeminiIntelligenceReport(snapshot) {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return buildDeterministicFallbackReport(
      snapshot,
      "missing_key",
      "GEMINI_API_KEY / GOOGLE_API_KEY is not configured in backend/.env. Showing data-driven analysis built directly from your real metrics."
    );
  }

  const configuredModel = (process.env.GEMINI_MODEL || "").trim();
  const modelsToTry = [
    ...new Set(
      [
        configuredModel,
        "gemini-3-flash-preview",
        "gemini-3.1-flash-lite-preview",
        "gemini-flash-latest",
        "gemini-flash-lite-latest",
      ].filter(Boolean)
    ),
  ];

  // Compact strictly factual payload for Gemini
  const promptContext = {
    hasAnyData: snapshot.hasAnyData,
    connectedProfiles: snapshot.connectedProfiles,
    overview: snapshot.overview,
    difficultySummary: snapshot.difficultySummary,
    strongTopics: snapshot.strongTopics.map((t) => ({
      topic: t.topic,
      score: t.proficiencyScore,
      curated: `${t.curatedSolved}/${t.curatedTotal}`,
      lcTagSolved: t.lcTagSolved,
      easy: t.easySolved,
      medium: t.mediumSolved,
      hard: t.hardSolved,
    })),
    weakTopics: snapshot.weakTopics.map((t) => ({
      topic: t.topic,
      score: t.proficiencyScore,
      curated: `${t.curatedSolved}/${t.curatedTotal}`,
      lcTagSolved: t.lcTagSolved,
      easy: t.easySolved,
      medium: t.mediumSolved,
      hard: t.hardSolved,
    })),
    candidateUnsolvedProblems: snapshot.recommendedProblems.map((p) => ({
      title: p.title,
      topic: p.topic,
      difficulty: p.difficulty,
    })),
  };

  const prompt = `You are a senior algorithms coach analyzing a student's REAL DSA problem-solving telemetry.
STRICT RULES:
1. Only cite numbers, topics, platforms, acceptance rates, and problem titles that appear in the JSON below. NEVER invent statistics or fake problem names.
2. In sevenDayPlan, each day's "problemTitles" MUST only use exact titles from "candidateUnsolvedProblems".
3. Respond strictly as valid JSON matching this schema:
{
  "executiveSummary": "2-3 concise sentences summarizing real strengths, weaknesses, and difficulty/acceptance balance.",
  "weaknessExplanations": [
    {
      "topic": "Exact topic name from weakTopics",
      "diagnosis": "1 sentence grounded in their actual numbers",
      "rootCause": "1 sentence explaining the likely bottleneck (e.g. missing pattern, difficulty jump, acceptance drop)",
      "focusPattern": "Specific algorithmic technique/pattern to practice next"
    }
  ],
  "recommendations": ["3 to 5 specific, actionable recommendations grounded in the user's metrics"],
  "sevenDayPlan": [
    {
      "day": 1,
      "title": "Short day title",
      "focusTopic": "Topic name",
      "goal": "Concrete daily outcome",
      "tasks": ["2-3 specific study/practice tasks"],
      "problemTitles": ["Exact title(s) from candidateUnsolvedProblems"]
    }
  ]
}

USER TELEMETRY JSON:
${JSON.stringify(promptContext)}`;

  let lastError = null;
  for (const model of modelsToTry) {
    try {
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.35,
            responseMimeType: "application/json",
          },
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        throw new Error(`Gemini API ${model} returned ${res.status}: ${errBody.slice(0, 180)}`);
      }

      const data = await res.json();
      const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!rawText) throw new Error(`Gemini ${model} returned empty content`);

      const cleaned = rawText
        .replace(/^```json\s*/i, "")
        .replace(/```$/i, "")
        .trim();
      const parsed = JSON.parse(cleaned);

      if (!parsed.executiveSummary || !Array.isArray(parsed.sevenDayPlan)) {
        throw new Error("Gemini response missing required JSON fields");
      }

      return {
        aiPowered: true,
        aiStatus: "active",
        aiModel: model,
        aiNote: null,
        executiveSummary: parsed.executiveSummary,
        weaknessExplanations: Array.isArray(parsed.weaknessExplanations)
          ? parsed.weaknessExplanations
          : [],
        recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : [],
        sevenDayPlan: parsed.sevenDayPlan.slice(0, 7),
      };
    } catch (err) {
      lastError = err.message;
    }
  }

  return buildDeterministicFallbackReport(
    snapshot,
    "api_error",
    `Gemini request failed (${lastError}). Showing data-driven analysis from your real metrics.`
  );
}
