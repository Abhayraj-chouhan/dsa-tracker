import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  getGeminiApiKey,
  generateGeminiIntelligenceReport,
} from "../src/services/geminiAdvisor.js";

describe("geminiAdvisor", () => {
  let prevGeminiKey;
  let prevGoogleKey;

  beforeEach(() => {
    prevGeminiKey = process.env.GEMINI_API_KEY;
    prevGoogleKey = process.env.GOOGLE_API_KEY;
  });

  afterEach(() => {
    if (prevGeminiKey === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevGeminiKey;

    if (prevGoogleKey === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogleKey;
  });

  it("ignores placeholder API keys and reads GEMINI_API_KEY or GOOGLE_API_KEY", () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;
    assert.equal(getGeminiApiKey(), "");

    process.env.GEMINI_API_KEY = "your-gemini-api-key";
    assert.equal(getGeminiApiKey(), "");

    process.env.GOOGLE_API_KEY = "test-google-key-value";
    assert.equal(getGeminiApiKey(), "test-google-key-value");
  });

  it("builds a 7-day deterministic fallback plan when API key is missing", async () => {
    delete process.env.GEMINI_API_KEY;
    delete process.env.GOOGLE_API_KEY;

    const mockSnapshot = {
      hasAnyData: true,
      connectedProfiles: { leetcode: "demo", gfg: null, codeforces: null },
      overview: { overallReadiness: 45 },
      difficultySummary: {
        leetcode: {
          total: 20,
          easy: 12,
          medium: 7,
          hard: 1,
          acceptanceRates: { all: 55.2, hard: 30.0 },
        },
        gfg: null,
      },
      topicAnalysis: [{ topic: "Arrays", proficiencyScore: 72 }],
      strongTopics: [{ topic: "Arrays", proficiencyScore: 72 }],
      weakTopics: [
        {
          topic: "Graphs",
          proficiencyScore: 15,
          curatedSolved: 1,
          curatedTotal: 20,
          lcTagSolved: 2,
          mediumSolved: 1,
          hardSolved: 0,
        },
      ],
      recommendedProblems: [
        {
          id: 154,
          title: "Number of Islands",
          topic: "Graphs",
          difficulty: "Medium",
        },
      ],
    };

    const report = await generateGeminiIntelligenceReport(mockSnapshot);
    assert.equal(report.aiPowered, false);
    assert.equal(report.aiStatus, "missing_key");
    assert.equal(report.sevenDayPlan.length, 7);
    assert.ok(report.executiveSummary.includes("45/100"));
    assert.ok(report.recommendations.length >= 2);
  });
});
