import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { curatedQuestions, findCuratedProblemId } from "../src/data/curatedProblems.js";
import { extractHandle } from "../src/services/platformFetcher.js";
import {
  buildProblemKey,
  detectPlatformFromUrl,
  normalizeExternalProblem,
} from "../src/services/sheetFetcher.js";

describe("curatedProblems", () => {
  it("contains 250 curated questions with unique IDs", () => {
    assert.equal(curatedQuestions.length, 250);
    const ids = new Set(curatedQuestions.map((q) => q.id));
    assert.equal(ids.size, 250);
  });

  it("matches curated problem ID by slug, URL, and title", () => {
    assert.equal(findCuratedProblemId({ problemSlug: "two-sum" }), 1);
    assert.equal(
      findCuratedProblemId({ url: "https://leetcode.com/problems/lru-cache/description/" }),
      54
    );
    assert.equal(findCuratedProblemId({ title: "19. Trapping Rain Water" }), 19);
    assert.equal(findCuratedProblemId({ problemSlug: "nonexistent-problem-xyz" }), null);
  });
});

describe("platformFetcher.extractHandle", () => {
  it("extracts clean handle from full profile URLs and @handles", () => {
    assert.equal(
      extractHandle("gfg", "https://www.geeksforgeeks.org/profile/abhayrajsinghz2sr/"),
      "abhayrajsinghz2sr"
    );
    assert.equal(
      extractHandle("leetcode", "https://leetcode.com/u/abhaysinh123/?tab=submissions"),
      "abhaysinh123"
    );
    assert.equal(extractHandle("codeforces", "  @tourist "), "tourist");
  });
});

describe("sheetFetcher normalization helpers", () => {
  it("detects platform codes from problem URLs", () => {
    assert.equal(detectPlatformFromUrl("https://leetcode.com/problems/3sum/"), "LC");
    assert.equal(detectPlatformFromUrl("https://www.geeksforgeeks.org/problems/rat-in-a-maze/"), "GFG");
    assert.equal(detectPlatformFromUrl("https://codeforces.com/problemset/problem/282/A"), "CF");
    assert.equal(detectPlatformFromUrl("https://takeuforward.org/plus/dsa/problems/two-sum"), "TUF");
  });

  it("builds canonical problem keys across platforms", () => {
    assert.equal(
      buildProblemKey({ link: "https://leetcode.com/problems/two-sum/", title: "Two Sum", sheetId: "s", index: 0 }),
      "lc:two-sum"
    );
    assert.equal(
      buildProblemKey({ link: "https://codeforces.com/contest/514/problem/A", title: "Chewbaсca", sheetId: "s", index: 1 }),
      "cf:514a"
    );
    assert.equal(
      buildProblemKey({ link: "#", title: "Custom Question", sheetId: "striver-sde", index: 2 }),
      "striver-sde:custom-question"
    );
  });

  it("normalizes external problem and links matching curatedId", () => {
    const p = normalizeExternalProblem({
      title: "Two Sum",
      topic: "Arrays & Hashing",
      difficulty: "easy",
      link: "https://leetcode.com/problems/two-sum/",
      sheetId: "neetcode-150",
      index: 0,
    });
    assert.equal(p.problemKey, "lc:two-sum");
    assert.equal(p.curatedId, 1);
    assert.equal(p.difficulty, "Easy");
    assert.equal(p.platform, "LC");
  });
});
