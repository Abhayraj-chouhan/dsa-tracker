import React, { useState, useEffect, useCallback, useMemo } from "react";
import { apiGet } from "../apiClient.jsx";
import { useAppContext } from "../App";

/* ─── SVG Donut Pie Chart ─── */
function DifficultyPieChart({ easy, medium, hard }) {
  const total = easy + medium + hard;
  if (total === 0) {
    return (
      <div className="h-pie-empty">
        <svg width="140" height="140" viewBox="0 0 140 140">
          <circle cx="70" cy="70" r="56" fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="14" />
        </svg>
        <div className="h-pie-center-label">
          <span className="h-pie-total">0</span>
          <span className="h-pie-total-lbl">Solved</span>
        </div>
      </div>
    );
  }

  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const gap = 3; // gap in degrees between segments
  const gapLength = (gap / 360) * circumference;

  const easyPct = easy / total;
  const medPct = medium / total;
  const hardPct = hard / total;

  const segments = [
    { pct: easyPct, color: "#10B981", label: "Easy", count: easy },
    { pct: medPct, color: "#F59E0B", label: "Medium", count: medium },
    { pct: hardPct, color: "#EF4444", label: "Hard", count: hard },
  ].filter((s) => s.count > 0);

  let cumulativeOffset = 0;

  return (
    <div className="h-pie-wrap">
      <div className="h-pie-svg-wrap">
        <svg width="160" height="160" viewBox="0 0 160 160">
          {/* Background ring */}
          <circle cx="80" cy="80" r={radius} fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="16" />
          {segments.map((seg, i) => {
            const segLength = seg.pct * circumference - (segments.length > 1 ? gapLength : 0);
            const offset = circumference - cumulativeOffset;
            cumulativeOffset += seg.pct * circumference;
            return (
              <circle
                key={i}
                cx="80"
                cy="80"
                r={radius}
                fill="none"
                stroke={seg.color}
                strokeWidth="16"
                strokeDasharray={`${Math.max(segLength, 1)} ${circumference}`}
                strokeDashoffset={offset}
                strokeLinecap="round"
                transform="rotate(-90 80 80)"
                style={{ transition: "stroke-dasharray 0.6s ease, stroke-dashoffset 0.6s ease" }}
              />
            );
          })}
        </svg>
        <div className="h-pie-center-label">
          <span className="h-pie-total">{total}</span>
          <span className="h-pie-total-lbl">Solved</span>
        </div>
      </div>
      <div className="h-pie-legend">
        {[
          { color: "#10B981", label: "Easy", count: easy },
          { color: "#F59E0B", label: "Medium", count: medium },
          { color: "#EF4444", label: "Hard", count: hard },
        ].map((item) => (
          <div key={item.label} className="h-pie-legend-item">
            <span className="h-legend-dot" style={{ background: item.color }} />
            <span className="h-legend-label">{item.label}</span>
            <span className="h-legend-count">{item.count}</span>
            <span className="h-legend-pct">
              {total > 0 ? `${Math.round((item.count / total) * 100)}%` : "0%"}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Time Period Options ─── */
const TIME_PERIODS = [
  { key: "1m", label: "1 Month", months: 1 },
  { key: "2m", label: "2 Months", months: 2 },
  { key: "3m", label: "3 Months", months: 3 },
  { key: "6m", label: "6 Months", months: 6 },
  { key: "1y", label: "1 Year", months: 12 },
  { key: "all", label: "All Time", months: null },
];

function getDateAgo(months) {
  if (months === null) return null;
  const d = new Date();
  d.setMonth(d.getMonth() - months);
  d.setHours(0, 0, 0, 0);
  return d;
}

export default function SubmissionHistory() {
  const { user } = useAppContext();
  const [history, setHistory] = useState([]);
  const [stats, setStats] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Filters
  const [search, setSearch] = useState("");
  const [platformFilter, setPlatformFilter] = useState("all");
  const [diffFilter, setDiffFilter] = useState("all");
  const [timePeriod, setTimePeriod] = useState("all");
  const [sortBy, setSortBy] = useState("latest");

  const fetchHistory = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const res = await apiGet("/submissions/history");
      if (res && res.success) {
        setHistory(res.history || []);
        setStats(res.stats || null);
      } else {
        setHistory([]);
      }
    } catch (err) {
      console.error("Failed to load question history:", err);
      setError(err.message || "Failed to load submission history");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchHistory();
    }
  }, [user, fetchHistory]);

  // Relative time helper
  const formatRelativeTime = (isoString) => {
    if (!isoString) return "Recently";
    try {
      const date = new Date(isoString);
      const now = new Date();
      const diffSec = Math.floor((now - date) / 1000);
      if (diffSec < 60) return "Just now";
      const diffMin = Math.floor(diffSec / 60);
      if (diffMin < 60) return `${diffMin}m ago`;
      const diffHr = Math.floor(diffMin / 60);
      if (diffHr < 24) return `${diffHr}h ago`;
      const diffDays = Math.floor(diffHr / 24);
      if (diffDays < 7) return `${diffDays}d ago`;
      return date.toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
        year: date.getFullYear() !== now.getFullYear() ? "numeric" : undefined,
      });
    } catch {
      return "Recently";
    }
  };

  // ─── Time-filtered data ───
  const selectedPeriod = TIME_PERIODS.find((p) => p.key === timePeriod) || TIME_PERIODS[5];
  const cutoffDate = getDateAgo(selectedPeriod.months);

  const timeFilteredHistory = useMemo(() => {
    if (!cutoffDate) return history;
    return history.filter((item) => {
      const itemDate = new Date(item.submissionTime);
      return itemDate >= cutoffDate;
    });
  }, [history, cutoffDate]);

  // ─── Difficulty counts for pie chart (after time filter) ───
  const diffCounts = useMemo(() => {
    let easy = 0, medium = 0, hard = 0;
    timeFilteredHistory.forEach((item) => {
      const d = (item.difficulty || "").toLowerCase();
      if (d === "easy") easy++;
      else if (d === "medium") medium++;
      else if (d === "hard") hard++;
      else medium++; // default unknown to medium
    });
    return { easy, medium, hard };
  }, [timeFilteredHistory]);

  // ─── Platform counts (after time filter) ───
  const platCounts = useMemo(() => {
    let leetcode = 0, geeksforgeeks = 0, codeforces = 0;
    timeFilteredHistory.forEach((item) => {
      if (item.platform === "leetcode") leetcode++;
      else if (item.platform === "geeksforgeeks") geeksforgeeks++;
      else if (item.platform === "codeforces") codeforces++;
    });
    return { leetcode, geeksforgeeks, codeforces };
  }, [timeFilteredHistory]);

  // ─── Full filter + sort (time + platform + difficulty + search) ───
  const filteredList = timeFilteredHistory.filter((item) => {
    if (platformFilter !== "all" && item.platform !== platformFilter) return false;
    if (diffFilter !== "all" && (item.difficulty || "").toLowerCase() !== diffFilter.toLowerCase()) return false;
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      const matchTitle = (item.title || "").toLowerCase().includes(q);
      const matchSlug = (item.problemSlug || "").toLowerCase().includes(q);
      const matchTags = (item.tags || []).some((t) => t.toLowerCase().includes(q));
      if (!matchTitle && !matchSlug && !matchTags) return false;
    }
    return true;
  });

  const sortedList = [...filteredList].sort((a, b) => {
    if (sortBy === "percentile") {
      return (b.runtimePercentile || 0) - (a.runtimePercentile || 0);
    }
    const timeA = new Date(a.submissionTime).getTime() || 0;
    const timeB = new Date(b.submissionTime).getTime() || 0;
    return sortBy === "oldest" ? timeA - timeB : timeB - timeA;
  });

  return (
    <div className="history-container">
      {/* ─── Time Period Filter Bar ─── */}
      <div className="h-time-filter-bar">
        <span className="h-time-label">📅 Time Period</span>
        <div className="h-time-pills">
          {TIME_PERIODS.map((tp) => (
            <button
              key={tp.key}
              className={`h-time-pill ${timePeriod === tp.key ? "active" : ""}`}
              onClick={() => setTimePeriod(tp.key)}
            >
              {tp.label}
            </button>
          ))}
        </div>
      </div>

      {/* ─── Analytics Dashboard: Pie Chart + Stats ─── */}
      <div className="h-analytics-row">
        {/* Pie Chart Section */}
        <div className="h-pie-section">
          <div className="h-section-header">
            <h3>Difficulty Breakdown</h3>
            <span className="h-section-sub">
              {selectedPeriod.key === "all" ? "All Time" : `Last ${selectedPeriod.label}`}
            </span>
          </div>
          <DifficultyPieChart
            easy={diffCounts.easy}
            medium={diffCounts.medium}
            hard={diffCounts.hard}
          />
        </div>

        {/* Stats Cards Section */}
        <div className="h-stats-section">
          <div className="h-section-header">
            <h3>Platform Stats</h3>
            <span className="h-section-sub">
              {timeFilteredHistory.length} questions solved
            </span>
          </div>

          <div className="h-mini-stats-grid">
            <div className="h-mini-stat-card primary">
              <span className="h-mini-stat-icon">🏆</span>
              <div className="h-mini-stat-info">
                <span className="h-mini-val">{timeFilteredHistory.length}</span>
                <span className="h-mini-lbl">Total Solved</span>
              </div>
            </div>

            <div className="h-mini-stat-card lc">
              <span className="h-mini-stat-icon plat-lc">LC</span>
              <div className="h-mini-stat-info">
                <span className="h-mini-val">{platCounts.leetcode}</span>
                <span className="h-mini-lbl">LeetCode</span>
              </div>
            </div>

            <div className="h-mini-stat-card gfg">
              <span className="h-mini-stat-icon plat-gfg">GFG</span>
              <div className="h-mini-stat-info">
                <span className="h-mini-val">{platCounts.geeksforgeeks}</span>
                <span className="h-mini-lbl">GeeksforGeeks</span>
              </div>
            </div>

            <div className="h-mini-stat-card cf">
              <span className="h-mini-stat-icon plat-cf">CF</span>
              <div className="h-mini-stat-info">
                <span className="h-mini-val">{platCounts.codeforces}</span>
                <span className="h-mini-lbl">Codeforces</span>
              </div>
            </div>

            <div className="h-mini-stat-card speed">
              <span className="h-mini-stat-icon">⚡</span>
              <div className="h-mini-stat-info">
                <span className="h-mini-val">
                  {stats?.avgRuntimePercentile != null ? `${stats.avgRuntimePercentile}%` : "—"}
                </span>
                <span className="h-mini-lbl">Avg. Beats</span>
              </div>
            </div>

            <div className="h-mini-stat-card streak">
              <span className="h-mini-stat-icon">🔥</span>
              <div className="h-mini-stat-info">
                <span className="h-mini-val">
                  {(() => {
                    // Calculate daily streak within time period
                    const dates = new Set(
                      timeFilteredHistory.map((h) =>
                        new Date(h.submissionTime).toISOString().slice(0, 10)
                      )
                    );
                    return dates.size;
                  })()}
                </span>
                <span className="h-mini-lbl">Active Days</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* ─── Controls & Filter Bar ─── */}
      <div className="history-controls-bar">
        <div className="h-search-wrap">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="11" cy="11" r="8" />
            <line x1="21" y1="21" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="text"
            className="h-search-input"
            placeholder="Search solved questions or tags..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search && (
            <button className="h-search-clear" onClick={() => setSearch("")}>✕</button>
          )}
        </div>

        {/* Platform Selector */}
        <div className="h-filter-group">
          <button
            className={`h-pill ${platformFilter === "all" ? "active" : ""}`}
            onClick={() => setPlatformFilter("all")}
          >
            All Platforms
          </button>
          <button
            className={`h-pill lc-pill ${platformFilter === "leetcode" ? "active" : ""}`}
            onClick={() => setPlatformFilter("leetcode")}
          >
            LeetCode
          </button>
          <button
            className={`h-pill gfg-pill ${platformFilter === "geeksforgeeks" ? "active" : ""}`}
            onClick={() => setPlatformFilter("geeksforgeeks")}
          >
            GFG
          </button>
          <button
            className={`h-pill cf-pill ${platformFilter === "codeforces" ? "active" : ""}`}
            onClick={() => setPlatformFilter("codeforces")}
          >
            Codeforces
          </button>
        </div>

        {/* Difficulty Selector */}
        <div className="h-filter-group">
          <button className={`h-pill ${diffFilter === "all" ? "active" : ""}`} onClick={() => setDiffFilter("all")}>All</button>
          <button className={`h-pill diff-easy ${diffFilter === "Easy" ? "active" : ""}`} onClick={() => setDiffFilter("Easy")}>Easy</button>
          <button className={`h-pill diff-med ${diffFilter === "Medium" ? "active" : ""}`} onClick={() => setDiffFilter("Medium")}>Med</button>
          <button className={`h-pill diff-hard ${diffFilter === "Hard" ? "active" : ""}`} onClick={() => setDiffFilter("Hard")}>Hard</button>
        </div>

        {/* Sort & Refresh */}
        <div className="h-actions-group">
          <select
            className="h-sort-select"
            value={sortBy}
            onChange={(e) => setSortBy(e.target.value)}
          >
            <option value="latest">Latest Solved</option>
            <option value="oldest">Oldest First</option>
            <option value="percentile">Top Percentile</option>
          </select>

          <button
            className="h-refresh-btn"
            title="Refresh history"
            onClick={fetchHistory}
            disabled={loading}
          >
            <svg
              className={loading ? "spin" : ""}
              width="15"
              height="15"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <path d="M23 4v6h-6" />
              <path d="M1 20v-6h6" />
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
            </svg>
            <span>{loading ? "Refreshing..." : "Refresh"}</span>
          </button>
        </div>
      </div>

      {/* ─── Question History Table / Feed ─── */}
      {loading && history.length === 0 ? (
        <div className="h-loading-state">
          <div className="app-loading-spinner"></div>
          <p>Loading your solved question history...</p>
        </div>
      ) : error ? (
        <div className="h-error-state">
          <p>⚠️ {error}</p>
          <button className="btn-secondary" onClick={fetchHistory}>Retry</button>
        </div>
      ) : sortedList.length === 0 ? (
        <div className="h-empty-state">
          <div className="h-empty-icon">🧩</div>
          <h3>No Solved Questions Found</h3>
          <p>
            {history.length === 0
              ? "Mark solved problems in your Problem List or Practice Sheets to build your question history."
              : "No questions match your current filters. Try resetting search, platform, or time period filters."}
          </p>
          {(history.length > 0 || timePeriod !== "all") && (
            <button
              className="btn-secondary"
              onClick={() => {
                setSearch("");
                setPlatformFilter("all");
                setDiffFilter("all");
                setTimePeriod("all");
              }}
            >
              Clear All Filters
            </button>
          )}
        </div>
      ) : (
        <div className="history-feed">
          <div className="history-feed-header">
            <span>
              Showing {sortedList.length} of {timeFilteredHistory.length} solved questions
              {timePeriod !== "all" && ` • Last ${selectedPeriod.label}`}
            </span>
          </div>

          <div className="history-cards-list">
            {sortedList.map((item, idx) => {
              const platName =
                item.platform === "leetcode"
                  ? "LeetCode"
                  : item.platform === "geeksforgeeks"
                  ? "GeeksforGeeks"
                  : "Codeforces";
              const platClass =
                item.platform === "leetcode"
                  ? "lc"
                  : item.platform === "geeksforgeeks"
                  ? "gfg"
                  : "cf";
              const diffClass = (item.difficulty || "medium").toLowerCase();

              return (
                <div key={item.id || idx} className="h-card">
                  <div className="h-card-left">
                    <span className={`h-plat-badge ${platClass}`}>
                      <span className={`plat-dot ${platClass}`}></span>
                      {platName}
                    </span>
                    <span className={`h-diff-badge ${diffClass}`}>
                      {item.difficulty || "Medium"}
                    </span>
                  </div>

                  <div className="h-card-main">
                    <div className="h-card-title-row">
                      <a
                        href={item.url || "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="h-card-title"
                        title={item.title}
                      >
                        {item.title}
                      </a>
                      {item.url && (
                        <a href={item.url} target="_blank" rel="noreferrer" className="h-open-icon" title="Open problem in new tab">↗</a>
                      )}
                    </div>

                    <div className="h-card-tags">
                      {item.tags && item.tags.length > 0 ? (
                        item.tags.slice(0, 4).map((tag, tIdx) => (
                          <span key={tIdx} className="h-tag-pill">{tag}</span>
                        ))
                      ) : (
                        <span className="h-tag-pill muted">General</span>
                      )}
                    </div>
                  </div>

                  <div className="h-card-right">
                    <div className="h-metrics-cluster">
                      {item.runtimePercentile != null ? (
                        <div className="h-metric-badge speed" title={`Runtime: ${item.runtimeMs || "—"} ms`}>
                          <span className="m-icon">⚡</span>
                          <span className="m-text">Beats {item.runtimePercentile}%</span>
                        </div>
                      ) : item.runtimeMs != null ? (
                        <div className="h-metric-badge speed" title="Execution runtime">
                          <span className="m-icon">⚡</span>
                          <span className="m-text">{item.runtimeMs}ms</span>
                        </div>
                      ) : null}

                      {item.memoryPercentile != null && (
                        <div className="h-metric-badge memory" title={`Memory: ${item.memoryMb || "—"} MB`}>
                          <span className="m-icon">💾</span>
                          <span className="m-text">Beats {item.memoryPercentile}%</span>
                        </div>
                      )}

                      {item.source === "tracker" && (
                        <div className="h-metric-badge tracker" title="Verified in curated curriculum">
                          <span className="m-icon">✓</span>
                          <span className="m-text">Curated</span>
                        </div>
                      )}
                    </div>

                    <div className="h-timestamp" title={new Date(item.submissionTime).toLocaleString()}>
                      {formatRelativeTime(item.submissionTime)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
