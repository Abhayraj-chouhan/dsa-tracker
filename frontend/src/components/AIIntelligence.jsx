import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  Cell,
  CartesianGrid,
  Legend,
} from "recharts";
import { useAppContext } from "../App";
import { apiGet, apiPost } from "../apiClient.jsx";
import { saveProgress } from "../storage-react.jsx";

function getScoreColor(score) {
  if (score >= 70) return "#10B981";
  if (score >= 40) return "#F59E0B";
  return "#EF4444";
}

function TopicChartTooltip({ active, payload }) {
  if (!active || !payload || !payload.length) return null;
  const d = payload[0].payload;
  return (
    <div className="ai-chart-tooltip">
      <div className="ai-tt-title">{d.topic}</div>
      <div className="ai-tt-row">
        <span>Proficiency:</span>
        <strong style={{ color: getScoreColor(d.proficiencyScore) }}>
          {d.proficiencyScore}/100 ({d.status})
        </strong>
      </div>
      <div className="ai-tt-row">
        <span>Curated Sheet:</span>
        <span>{d.curatedSolved}/{d.curatedTotal}</span>
      </div>
      {d.lcTagSolved > 0 && (
        <div className="ai-tt-row">
          <span>LeetCode Tags:</span>
          <span>{d.lcTagSolved} solved</span>
        </div>
      )}
      <div className="ai-tt-row">
        <span>E / M / H:</span>
        <span>{d.easySolved} / {d.mediumSolved} / {d.hardSolved}</span>
      </div>
    </div>
  );
}

export default function AIIntelligence() {
  const { user, solved, setSolved, toggleProblem, setActiveTab } = useAppContext();

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [syncingLive, setSyncingLive] = useState(false);
  const [liveToast, setLiveToast] = useState(null); // { problem, verified }
  const [verifyPrompt, setVerifyPrompt] = useState(null); // { problem, lcUsername, message }
  const [error, setError] = useState("");
  const [selectedDay, setSelectedDay] = useState(1);

  const loadIntelligence = useCallback(async () => {
    if (!user) return;
    try {
      setData(null);
      setLoading(true);
      setError("");
      const res = await apiGet("/intelligence");
      setData(res);
    } catch (err) {
      setError(err.message || "Failed to load AI DSA Intelligence");
    } finally {
      setLoading(false);
    }
  }, [user?.uid]);

  useEffect(() => {
    loadIntelligence();
  }, [loadIntelligence]);

  // Real-time refresh when user returns from solving on LeetCode / GFG
  const lastFocusSyncRef = useRef(0);
  useEffect(() => {
    if (!user) return;
    const onFocusSync = async () => {
      if (document.visibilityState !== "visible") return;
      const now = Date.now();
      if (now - lastFocusSyncRef.current < 3000) return;
      lastFocusSyncRef.current = now;
      try {
        setSyncingLive(true);
        const res = await apiGet("/intelligence?refresh=true");
        if (res?.snapshot) setData(res);
      } catch {
        // Silent background refresh
      } finally {
        setSyncingLive(false);
      }
    };
    window.addEventListener("focus", onFocusSync);
    document.addEventListener("visibilitychange", onFocusSync);
    return () => {
      window.removeEventListener("focus", onFocusSync);
      document.removeEventListener("visibilitychange", onFocusSync);
    };
  }, [user?.uid]);

  const handleToggleRecommended = async (q, forceManual = false) => {
    try {
      setSyncingLive(true);
      setVerifyPrompt(null);

      // If already solved locally, allow immediate un-mark via toggleProblem
      if (solved.has(q.id)) {
        await toggleProblem(q.id);
        const res = await apiGet("/intelligence?liveMetricsOnly=true");
        if (res?.snapshot) setData(res);
        setLiveToast(null);
        return;
      }

      const res = await apiPost("/intelligence/verify-solve", {
        problemId: q.id,
        forceManual,
      });

      if (res && res.marked === false) {
        setVerifyPrompt({
          problem: q,
          lcUsername: res.lcUsername,
          message: res.message,
        });
        return;
      }

      if (res && res.marked) {
        setSolved((prev) => {
          const next = new Set(prev);
          next.add(q.id);
          if (user) saveProgress(user.uid, next);
          return next;
        });
        if (res.snapshot) {
          setData((prev) => ({
            ...prev,
            snapshot: res.snapshot,
            aiReport: res.aiReport || prev?.aiReport,
          }));
        }
        setLiveToast({ problem: q, verified: res.verified });
      }
    } catch (err) {
      setError(err.message || "Failed to verify problem");
    } finally {
      setSyncingLive(false);
    }
  };

  const handleUndoSolve = async (q) => {
    try {
      setSyncingLive(true);
      await toggleProblem(q.id);
      const res = await apiGet("/intelligence?liveMetricsOnly=true");
      if (res?.snapshot) setData(res);
      setLiveToast(null);
    } catch (err) {
      setError(err.message || "Failed to undo");
    } finally {
      setSyncingLive(false);
    }
  };

  const handleRunAnalysis = async () => {
    try {
      setAnalyzing(true);
      setError("");
      const res = await apiPost("/intelligence/analyze", {});
      setData(res);
    } catch (err) {
      setError(err.message || "AI analysis failed");
    } finally {
      setAnalyzing(false);
    }
  };

  const snapshot = data?.snapshot;
  const aiReport = data?.aiReport;

  // Map problem title -> recommendedProblem object so 7-day plan titles link directly
  const problemByTitle = useMemo(() => {
    const map = new Map();
    (snapshot?.recommendedProblems || []).forEach((p) => {
      map.set(p.title.toLowerCase(), p);
    });
    return map;
  }, [snapshot]);

  // Weak topic explanation lookup from AI report
  const explanationByTopic = useMemo(() => {
    const map = new Map();
    (aiReport?.weaknessExplanations || []).forEach((w) => {
      if (w?.topic) map.set(w.topic.toLowerCase(), w);
    });
    return map;
  }, [aiReport]);

  // Chart data for Topic Proficiency (sorted descending for crisp readability)
  const topicChartData = useMemo(() => {
    if (!snapshot?.topicAnalysis) return [];
    return [...snapshot.topicAnalysis].sort(
      (a, b) => b.proficiencyScore - a.proficiencyScore
    );
  }, [snapshot]);

  // Chart data for Difficulty comparison across real connected sources
  const diffChartData = useMemo(() => {
    if (!snapshot?.difficultySummary) return [];
    const { leetcode, gfg, tracker } = snapshot.difficultySummary;
    return [
      {
        difficulty: "Easy",
        LeetCode: leetcode?.easy || 0,
        GeeksforGeeks: gfg?.easy || 0,
        Tracker: tracker?.easy || 0,
      },
      {
        difficulty: "Medium",
        LeetCode: leetcode?.medium || 0,
        GeeksforGeeks: gfg?.medium || 0,
        Tracker: tracker?.medium || 0,
      },
      {
        difficulty: "Hard",
        LeetCode: leetcode?.hard || 0,
        GeeksforGeeks: gfg?.hard || 0,
        Tracker: tracker?.hard || 0,
      },
    ];
  }, [snapshot]);

  if (loading && !data) {
    return (
      <div className="ai-loading-state">
        <div className="app-loading-spinner"></div>
        <p>Analyzing your LeetCode, GeeksforGeeks &amp; Tracker history...</p>
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="ai-error-state">
        <p>⚠️ {error}</p>
        <button className="btn-secondary" onClick={loadIntelligence}>
          Retry
        </button>
      </div>
    );
  }

  const ov = snapshot?.overview || {};
  const lcDiff = snapshot?.difficultySummary?.leetcode;
  const gfgDiff = snapshot?.difficultySummary?.gfg;
  const connected = snapshot?.connectedProfiles || {};
  const plan = aiReport?.sevenDayPlan || [];
  const activeDayPlan = plan.find((d) => d.day === selectedDay) || plan[0];

  return (
    <div className="ai-intel-container">
      {/* ─── Hero Bar ─── */}
      <div className="ai-hero-card">
        <div className="ai-hero-left">
          <div className="ai-hero-badges">
            <span className={`ai-engine-pill ${aiReport?.aiPowered ? "gemini" : "stat"}`}>
              {aiReport?.aiPowered
                ? `✨ Gemini AI (${aiReport.aiModel || "gemini"})`
                : "📊 Statistical Analysis"}
            </span>
            {connected.leetcode && (
              <span className="ai-source-pill lc">LC: @{connected.leetcode}</span>
            )}
            {connected.gfg && (
              <span className="ai-source-pill gfg">GFG: @{connected.gfg}</span>
            )}
            <span className="ai-source-pill tracker">
              Tracker: {ov.totalCuratedSolved || 0}/{ov.totalCuratedQuestions || 250}
            </span>
          </div>
          <h2>AI DSA Intelligence</h2>
          <p>
            Topic proficiency scoring, difficulty &amp; acceptance diagnostics, weak-area detection, and a 7-day plan built strictly from your real solving history.
          </p>
        </div>

        <div className="ai-hero-actions">
          {(!connected.leetcode || !connected.gfg) && (
            <button
              className="ai-link-profiles-btn"
              onClick={() => setActiveTab("profiles")}
            >
              Link {!connected.leetcode ? "LeetCode" : "GFG"} Profile →
            </button>
          )}
          <button
            id="btn-run-ai-analysis"
            className="ai-analyze-btn"
            onClick={handleRunAnalysis}
            disabled={analyzing}
          >
            {analyzing ? "Analyzing..." : "✨ Refresh AI Analysis"}
          </button>
        </div>
      </div>

      {/* Notices (Gemini status / fetch warnings) */}
      {aiReport?.aiNote && (
        <div className="ai-notice-banner">
          <span>ℹ️ {aiReport.aiNote}</span>
          {!data?.geminiConfigured && (
            <code>backend/.env → GEMINI_API_KEY=...</code>
          )}
        </div>
      )}

      {snapshot?.fetchWarnings?.length > 0 && (
        <div className="ai-warning-banner">
          ⚠️ {snapshot.fetchWarnings.join(" · ")}
        </div>
      )}

      {error && (
        <div className="ai-warning-banner">⚠️ {error}</div>
      )}

      {/* ─── KPI Overview Grid ─── */}
      <div className="ai-kpi-grid">
        <div className="ai-kpi-card readiness">
          <span className="ai-kpi-label">Overall DSA Readiness</span>
          <div className="ai-kpi-value-row">
            <span
              className="ai-kpi-val"
              style={{ color: getScoreColor(ov.overallReadiness || 0) }}
            >
              {ov.overallReadiness ?? 0}
            </span>
            <span className="ai-kpi-denom">/ 100</span>
          </div>
          <span className="ai-kpi-sub">
            {snapshot?.hasAnyData ? "Weighted across 17 DSA topics" : "Solve or link profiles to score"}
          </span>
        </div>

        <div className="ai-kpi-card">
          <span className="ai-kpi-label">Verified Problems Solved</span>
          <div className="ai-kpi-value-row">
            <span className="ai-kpi-val">
              {(ov.totalLcSolved || 0) + (ov.totalGfgSolved || 0) || ov.totalCuratedSolved || 0}
            </span>
            <span className="ai-kpi-denom">
              {ov.totalLcSolved || ov.totalGfgSolved ? "LC + GFG" : "Curated"}
            </span>
          </div>
          <span className="ai-kpi-sub">
            LC: {ov.totalLcSolved || 0} · GFG: {ov.totalGfgSolved || 0} · Sheet: {ov.totalCuratedSolved || 0}
          </span>
        </div>

        <div className="ai-kpi-card">
          <span className="ai-kpi-label">Submission Success Rate</span>
          <div className="ai-kpi-value-row">
            <span className="ai-kpi-val">
              {ov.overallAcceptanceRate != null ? `${ov.overallAcceptanceRate}%` : "—"}
            </span>
          </div>
          <span className="ai-kpi-sub">
            {lcDiff?.acceptanceRates
              ? `E ${lcDiff.acceptanceRates.easy ?? "—"}% · M ${lcDiff.acceptanceRates.medium ?? "—"}% · H ${lcDiff.acceptanceRates.hard ?? "—"}%`
              : "Link LeetCode for acceptance rate"}
          </span>
        </div>

        <div className="ai-kpi-card">
          <span className="ai-kpi-label">Topic Balance</span>
          <div className="ai-kpi-value-row">
            <span className="ai-kpi-val" style={{ color: "#10B981" }}>
              {ov.strongTopicCount || 0}
            </span>
            <span className="ai-kpi-denom">Strong</span>
            <span className="ai-kpi-val" style={{ color: "#EF4444", marginLeft: "10px" }}>
              {ov.weakTopicCount || 0}
            </span>
            <span className="ai-kpi-denom">Weak</span>
          </div>
          <span className="ai-kpi-sub">
            {ov.moderateTopicCount || 0} moderate topics (40–69)
          </span>
        </div>
      </div>

      {/* ─── AI Coach Executive Summary & Recommendations ─── */}
      <div className="ai-coach-card">
        <div className="ai-section-head">
          <h3>🧠 AI Performance Diagnosis</h3>
          {data?.lastAnalyzedAt && (
            <span className="ai-timestamp">
              Updated {new Date(data.lastAnalyzedAt).toLocaleString()}
            </span>
          )}
        </div>
        <p className="ai-exec-summary">{aiReport?.executiveSummary}</p>

        {aiReport?.recommendations?.length > 0 && (
          <div className="ai-recs-list">
            {aiReport.recommendations.map((rec, i) => (
              <div key={i} className="ai-rec-item">
                <span className="ai-rec-bullet">→</span>
                <span>{rec}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── Performance Charts Row ─── */}
      <div className="ai-charts-grid">
        {/* Topic Proficiency Bar Chart */}
        <div className="ai-panel">
          <div className="ai-section-head">
            <h3>Topic Proficiency (0–100)</h3>
            <div className="ai-legend-inline">
              <span><i style={{ background: "#10B981" }} />Strong (70+)</span>
              <span><i style={{ background: "#F59E0B" }} />Moderate (40–69)</span>
              <span><i style={{ background: "#EF4444" }} />Weak (&lt;40)</span>
            </div>
          </div>

          <div style={{ width: "100%", height: 420 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={topicChartData}
                layout="vertical"
                margin={{ top: 4, right: 20, left: 10, bottom: 4 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" horizontal={false} />
                <XAxis
                  type="number"
                  domain={[0, 100]}
                  tick={{ fill: "#94A3B8", fontSize: 11 }}
                  stroke="rgba(255,255,255,0.1)"
                />
                <YAxis
                  type="category"
                  dataKey="topic"
                  width={150}
                  tick={{ fill: "#E2E8F0", fontSize: 11 }}
                  stroke="rgba(255,255,255,0.1)"
                />
                <Tooltip content={<TopicChartTooltip />} cursor={{ fill: "rgba(255,255,255,0.03)" }} />
                <Bar dataKey="proficiencyScore" radius={[0, 4, 4, 0]} barSize={14}>
                  {topicChartData.map((entry, idx) => (
                    <Cell key={idx} fill={getScoreColor(entry.proficiencyScore)} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* Difficulty & Acceptance Breakdown Chart */}
        <div className="ai-panel">
          <div className="ai-section-head">
            <h3>Difficulty Distribution by Platform</h3>
            <span className="ai-sub-note">Actual solved counts</span>
          </div>

          <div style={{ width: "100%", height: 270 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={diffChartData} margin={{ top: 10, right: 16, left: 0, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.06)" vertical={false} />
                <XAxis dataKey="difficulty" tick={{ fill: "#E2E8F0", fontSize: 12 }} stroke="rgba(255,255,255,0.1)" />
                <YAxis tick={{ fill: "#94A3B8", fontSize: 11 }} stroke="rgba(255,255,255,0.1)" />
                <Tooltip
                  contentStyle={{
                    background: "#0E1017",
                    border: "1px solid rgba(255,255,255,0.12)",
                    borderRadius: "8px",
                    color: "#F8FAFC",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px", color: "#94A3B8" }} />
                <Bar dataKey="LeetCode" fill="#FFA116" radius={[4, 4, 0, 0]} />
                <Bar dataKey="GeeksforGeeks" fill="#10B981" radius={[4, 4, 0, 0]} />
                <Bar dataKey="Tracker" fill="#60A5FA" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          {/* Real Submission Acceptance Rates */}
          <div className="ai-acceptance-box">
            <div className="ai-acc-title">LeetCode Submission Success Rates</div>
            {lcDiff?.acceptanceRates ? (
              <div className="ai-acc-grid">
                {[
                  { label: "Easy", val: lcDiff.acceptanceRates.easy, color: "#10B981" },
                  { label: "Medium", val: lcDiff.acceptanceRates.medium, color: "#F59E0B" },
                  { label: "Hard", val: lcDiff.acceptanceRates.hard, color: "#EF4444" },
                ].map((item) => (
                  <div key={item.label} className="ai-acc-pill">
                    <span className="ai-acc-lbl">{item.label}</span>
                    <span className="ai-acc-num" style={{ color: item.color }}>
                      {item.val != null ? `${item.val}%` : "—"}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="ai-acc-empty">
                Connect your LeetCode username in Linked Profiles to analyze acceptance rates per difficulty.
              </p>
            )}
            {gfgDiff && (
              <div className="ai-gfg-line">
                GFG Coding Score: <strong>{gfgDiff.score}</strong> · Total Solved: <strong>{gfgDiff.total}</strong>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* ─── Weak & Strong Topic Cards ─── */}
      <div className="ai-topics-split">
        {/* Weak Topics */}
        <div className="ai-panel">
          <div className="ai-section-head">
            <h3>🎯 Weak &amp; Priority Topics</h3>
            <span className="ai-sub-note">Lowest proficiency areas</span>
          </div>
          <div className="ai-weak-grid">
            {(snapshot?.weakTopics || []).map((wt) => {
              const aiExp = explanationByTopic.get(wt.topic.toLowerCase());
              return (
                <div key={wt.topic} className="ai-weak-card">
                  <div className="ai-weak-top">
                    <span className="ai-weak-title">{wt.topic}</span>
                    <span className="ai-score-badge weak">{wt.proficiencyScore}/100</span>
                  </div>
                  <div className="ai-weak-bar-track">
                    <div
                      className="ai-weak-bar-fill"
                      style={{
                        width: `${Math.max(4, wt.proficiencyScore)}%`,
                        background: getScoreColor(wt.proficiencyScore),
                      }}
                    />
                  </div>
                  <div className="ai-weak-meta">
                    <span>Curated: {wt.curatedSolved}/{wt.curatedTotal}</span>
                    <span>LC Tags: {wt.lcTagSolved}</span>
                    <span>M/H: {wt.mediumSolved}/{wt.hardSolved}</span>
                  </div>
                  {aiExp && (
                    <div className="ai-weak-exp">
                      <p>{aiExp.diagnosis}</p>
                      <span className="ai-focus-tag">Focus: {aiExp.focusPattern}</span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Strong Topics */}
        <div className="ai-panel">
          <div className="ai-section-head">
            <h3>💪 Strong Topics</h3>
            <span className="ai-sub-note">Verified strengths</span>
          </div>
          {(snapshot?.strongTopics || []).length === 0 ? (
            <div className="ai-empty-sub">
              <p>
                No topics have reached 55+/100 proficiency yet. Keep solving Medium/Hard problems or link your LeetCode account to surface your strongest topics.
              </p>
            </div>
          ) : (
            <div className="ai-strong-grid">
              {snapshot.strongTopics.map((st) => (
                <div key={st.topic} className="ai-strong-card">
                  <div className="ai-weak-top">
                    <span className="ai-weak-title">{st.topic}</span>
                    <span className="ai-score-badge strong">{st.proficiencyScore}/100</span>
                  </div>
                  <div className="ai-weak-bar-track">
                    <div
                      className="ai-weak-bar-fill"
                      style={{ width: `${st.proficiencyScore}%`, background: "#10B981" }}
                    />
                  </div>
                  <div className="ai-weak-meta">
                    <span>Curated: {st.curatedSolved}/{st.curatedTotal}</span>
                    <span>LC Tags: {st.lcTagSolved}</span>
                    <span>E/M/H: {st.easySolved}/{st.mediumSolved}/{st.hardSolved}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ─── Personalized 7-Day Improvement Plan ─── */}
      <div className="ai-panel">
        <div className="ai-section-head">
          <h3>📅 Personalized 7-Day DSA Improvement Plan</h3>
          <span className="ai-sub-note">Tailored to your weak topics</span>
        </div>

        <div className="ai-days-tabs">
          {plan.map((d) => (
            <button
              key={d.day}
              className={`ai-day-pill ${selectedDay === d.day ? "active" : ""}`}
              onClick={() => setSelectedDay(d.day)}
            >
              <span>Day {d.day}</span>
              <small>{d.focusTopic}</small>
            </button>
          ))}
        </div>

        {activeDayPlan && (
          <div className="ai-day-detail">
            <div className="ai-day-detail-head">
              <div>
                <span className="ai-day-badge">DAY {activeDayPlan.day} · {activeDayPlan.focusTopic}</span>
                <h4>{activeDayPlan.title}</h4>
              </div>
            </div>
            <p className="ai-day-goal">
              <strong>Goal:</strong> {activeDayPlan.goal}
            </p>
            <div className="ai-day-columns">
              <div>
                <div className="ai-day-subhead">Action Checklist</div>
                <ul className="ai-day-tasks">
                  {(activeDayPlan.tasks || []).map((t, i) => (
                    <li key={i}>{t}</li>
                  ))}
                </ul>
              </div>
              <div>
                <div className="ai-day-subhead">Target Practice Problems</div>
                <div className="ai-day-probs">
                  {(activeDayPlan.problemTitles || []).map((title, i) => {
                    const match = problemByTitle.get(String(title).toLowerCase());
                    return match ? (
                      <a
                        key={i}
                        href={match.link}
                        target="_blank"
                        rel="noreferrer"
                        className="ai-day-prob-link"
                      >
                        <span>{match.title}</span>
                        <span className={`tag tag-diff ${match.difficulty.toLowerCase()}`}>
                          {match.difficulty}
                        </span>
                      </a>
                    ) : (
                      <div key={i} className="ai-day-prob-text">{title}</div>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* ─── Recommended Unsolved Problems ─── */}
      <div className="ai-panel">
        <div className="ai-section-head">
          <h3>🧩 Recommended Unsolved Problems for Weak Topics</h3>
          <span className="ai-sub-note">
            {syncingLive
              ? "Updating scores & rotating next recommendations..."
              : "Check off a solved problem to rotate in the next recommendation"}
          </span>
        </div>

        {verifyPrompt && (
          <div className="ai-verify-prompt">
            <div className="ai-verify-msg">
              <strong>⚠️ Not yet verified on LeetCode</strong>
              <p>{verifyPrompt.message}</p>
            </div>
            <div className="ai-verify-actions">
              <a
                href={verifyPrompt.problem.link}
                target="_blank"
                rel="noreferrer"
                className="solve-btn"
              >
                Solve on LeetCode &rarr;
              </a>
              <button
                type="button"
                className="ai-force-btn"
                onClick={() => handleToggleRecommended(verifyPrompt.problem, true)}
                disabled={syncingLive}
              >
                Mark Manually Anyway
              </button>
              <button
                type="button"
                className="ai-dismiss-btn"
                onClick={() => setVerifyPrompt(null)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}

        {liveToast && (
          <div className="ai-live-toast">
            <span>
              {liveToast.verified
                ? `✓ Verified on LeetCode! "${liveToast.problem.title}" marked solved — rotated in next recommendation.`
                : `✓ "${liveToast.problem.title}" marked solved — rotated in next recommendation.`}
            </span>
            <button
              type="button"
              className="ai-undo-btn"
              onClick={() => handleUndoSolve(liveToast.problem)}
              disabled={syncingLive}
            >
              Undo
            </button>
          </div>
        )}

        <div className="problems-list">
          {(snapshot?.recommendedProblems || []).map((q, idx) => {
            const isSolved = solved.has(q.id);
            return (
              <div key={q.id} className={`problem-row ${isSolved ? "solved" : ""}`}>
                <div
                  className={`prob-check ${isSolved ? "is-solved" : ""}`}
                  onClick={() => handleToggleRecommended(q)}
                  title={isSolved ? "Mark unsolved" : "Mark solved & recommend next"}
                >
                  {isSolved && (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                      <polyline points="20 6 9 17 4 12" />
                    </svg>
                  )}
                </div>
                <div className="prob-num">#{idx + 1}</div>
                <div className="ai-rec-prob-main">
                  <a href={q.link} target="_blank" rel="noreferrer" className="prob-title">
                    {q.title}
                  </a>
                  <span className="ai-rec-prob-reason">{q.reason}</span>
                </div>
                <div className="tags-group">
                  <span className="tag tag-topic">{q.topic}</span>
                  <span className={`tag tag-diff ${q.difficulty.toLowerCase()}`}>
                    {q.difficulty}
                  </span>
                  <span className={`tag tag-platform ${q.platform.toLowerCase()}`}>
                    <span className={`plat-icon ${q.platform.toLowerCase()}`}></span>
                    {q.platform === "LC" ? "LeetCode" : "GFG"}
                  </span>
                  <a href={q.link} target="_blank" rel="noreferrer" className="solve-btn">
                    Solve &rarr;
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
