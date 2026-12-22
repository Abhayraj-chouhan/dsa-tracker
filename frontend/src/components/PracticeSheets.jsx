import React, { useState, useEffect, useCallback, useMemo } from "react";
import { useAppContext } from "../App";
import { apiGet, apiPost, apiDelete } from "../apiClient.jsx";
import { questions as fallbackCurated } from "../data/questions.jsx";

const PROVIDER_FILTERS = [
  { key: "all", label: "All Platforms" },
  { key: "striver", label: "Striver (TUF)" },
  { key: "neetcode", label: "NeetCode" },
  { key: "leetcode", label: "LeetCode" },
  { key: "curated", label: "Curated" },
  { key: "custom", label: "Imported" },
];

const DEFAULT_FALLBACK_CATALOG = [
  {
    id: "all",
    name: "Master Curated 250",
    provider: "DSA Tracker",
    providerKey: "curated",
    tag: "MASTER",
    icon: "📚",
    color: "#F59E0B",
    desc: "Built-in master collection of 250 curated DSA problems across 17 topics.",
    approxCount: fallbackCurated.length,
  },
];

const LC_PRESETS = [
  { slug: "dynamic-programming", label: "Dynamic Programming" },
  { slug: "graph-theory", label: "Graph Theory" },
  { slug: "binary-search", label: "Binary Search" },
  { slug: "programming-skills", label: "Programming Skills" },
  { slug: "sql-50", label: "SQL 50" },
];

const PLATFORM_LABELS = {
  LC: "LeetCode",
  GFG: "GFG",
  CF: "Codeforces",
  TUF: "TUF",
  CN: "Code360",
};

export default function PracticeSheets() {
  const {
    user,
    selectedSheet,
    setSelectedSheet,
    sheetTopicF,
    setSheetTopicF,
    sheetDiffF,
    setSheetDiffF,
    sheetSearch,
    setSheetSearch,
    showCompletedSheets,
    setShowCompletedSheets,
    solved,
    sheetSolvedKeys,
    setSheetSolvedKeys,
    toggleSheetProblem,
  } = useAppContext();

  const [catalog, setCatalog] = useState(DEFAULT_FALLBACK_CATALOG);
  const [providerFilter, setProviderFilter] = useState("all");
  const [sheetCache, setSheetCache] = useState({});
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [loadingSheet, setLoadingSheet] = useState(false);
  const [sheetError, setSheetError] = useState(null);

  // View & sub-filters
  const [viewMode, setViewMode] = useState("grouped"); // "grouped" | "flat"
  const [sheetPlatF, setSheetPlatF] = useState("");
  const [expandedSections, setExpandedSections] = useState({});

  // Import External Sheet Modal
  const [showImportModal, setShowImportModal] = useState(false);
  const [importMode, setImportMode] = useState("leetcode-studyplan");
  const [importing, setImporting] = useState(false);
  const [importError, setImportError] = useState("");
  const [planUrlOrSlug, setPlanUrlOrSlug] = useState("");
  const [cfMinRating, setCfMinRating] = useState(800);
  const [cfMaxRating, setCfMaxRating] = useState(1200);
  const [cfTag, setCfTag] = useState("");
  const [cfLimit, setCfLimit] = useState(50);
  const [jsonUrl, setJsonUrl] = useState("");
  const [customName, setCustomName] = useState("");
  const [rawLinksText, setRawLinksText] = useState("");

  // Fetch sheet catalog + solved keys
  const loadCatalog = useCallback(async () => {
    if (!user) return;
    try {
      setLoadingCatalog(true);
      const data = await apiGet("/sheets/catalog");
      if (data && Array.isArray(data.sheets)) {
        setCatalog(data.sheets);
        if (Array.isArray(data.solvedKeys)) {
          setSheetSolvedKeys(new Set(data.solvedKeys));
        }
      }
    } catch (err) {
      console.warn("Failed to load sheets catalog:", err.message);
    } finally {
      setLoadingCatalog(false);
    }
  }, [user, setSheetSolvedKeys]);

  useEffect(() => {
    loadCatalog();
  }, [loadCatalog]);

  // Fetch problems for currently selected sheet
  const loadSheetData = useCallback(
    async (sheetId, forceRefresh = false) => {
      if (!sheetId) return;
      if (!forceRefresh && sheetCache[sheetId]) return;

      setLoadingSheet(true);
      setSheetError(null);
      try {
        const res = await apiGet(
          `/sheets/${encodeURIComponent(sheetId)}${forceRefresh ? "?refresh=true" : ""}`
        );
        if (res && Array.isArray(res.problems)) {
          setSheetCache((prev) => ({
            ...prev,
            [sheetId]: { meta: res.meta, problems: res.problems, fetchedAt: Date.now() },
          }));
          if (res.meta) {
            setCatalog((prev) =>
              prev.map((s) =>
                s.id === sheetId ? { ...s, approxCount: res.problems.length } : s
              )
            );
          }
        }
      } catch (err) {
        if (sheetId === "all") {
          setSheetCache((prev) => ({
            ...prev,
            all: {
              meta: DEFAULT_FALLBACK_CATALOG[0],
              problems: fallbackCurated.map((q) => ({ ...q, curatedId: q.id, problemKey: `curated:${q.id}` })),
            },
          }));
        } else {
          setSheetError(err.message || "Could not load external sheet");
        }
      } finally {
        setLoadingSheet(false);
      }
    },
    [sheetCache]
  );

  // Ensure selectedSheet exists in catalog; default cleanly
  useEffect(() => {
    if (!selectedSheet && catalog.length > 0) {
      setSelectedSheet(catalog[0].id);
    }
  }, [selectedSheet, catalog, setSelectedSheet]);

  useEffect(() => {
    if (selectedSheet) {
      loadSheetData(selectedSheet, false);
      setSheetTopicF("");
      setSheetPlatF("");
      setExpandedSections({});
    }
  }, [selectedSheet]); // eslint-disable-line react-hooks/exhaustive-deps

  const isProblemSolved = useCallback(
    (q) => Boolean((q.curatedId && solved.has(q.curatedId)) || (q.problemKey && sheetSolvedKeys.has(q.problemKey))),
    [solved, sheetSolvedKeys]
  );

  const activeMeta = useMemo(
    () => catalog.find((s) => s.id === selectedSheet) || catalog[0] || DEFAULT_FALLBACK_CATALOG[0],
    [catalog, selectedSheet]
  );

  const sheetQuestions = useMemo(
    () => sheetCache[activeMeta.id]?.problems || [],
    [sheetCache, activeMeta.id]
  );

  const visibleCatalog = useMemo(() => {
    if (providerFilter === "all") return catalog;
    return catalog.filter((s) => s.providerKey === providerFilter);
  }, [catalog, providerFilter]);

  const sheetTopics = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const q of sheetQuestions) {
      if (q.topic && !seen.has(q.topic)) {
        seen.add(q.topic);
        list.push(q.topic);
      }
    }
    return list;
  }, [sheetQuestions]);

  const sheetPlatforms = useMemo(() => {
    const seen = new Set();
    sheetQuestions.forEach((q) => {
      if (q.platform) seen.add(q.platform);
    });
    return [...seen];
  }, [sheetQuestions]);

  const filtered = useMemo(() => {
    return sheetQuestions.filter((q) => {
      if (
        sheetSearch &&
        !q.title.toLowerCase().includes(sheetSearch.toLowerCase()) &&
        !(q.topic || "").toLowerCase().includes(sheetSearch.toLowerCase())
      ) {
        return false;
      }
      if (sheetTopicF && q.topic !== sheetTopicF) return false;
      if (sheetDiffF && q.difficulty !== sheetDiffF) return false;
      if (sheetPlatF && q.platform !== sheetPlatF) return false;
      if (!showCompletedSheets && isProblemSolved(q)) return false;
      return true;
    });
  }, [sheetQuestions, sheetSearch, sheetTopicF, sheetDiffF, sheetPlatF, showCompletedSheets, isProblemSolved]);

  const groupedSections = useMemo(() => {
    const map = new Map();
    for (const q of filtered) {
      const key = q.topic || "General";
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(q);
    }
    return [...map.entries()];
  }, [filtered]);

  const totalCount = sheetQuestions.length || activeMeta.approxCount || 0;
  const sheetSolvedCount = useMemo(
    () => sheetQuestions.filter((q) => isProblemSolved(q)).length,
    [sheetQuestions, isProblemSolved]
  );
  const pct = sheetQuestions.length > 0 ? Math.round((sheetSolvedCount / sheetQuestions.length) * 100) : 0;

  const resetSheetFilters = () => {
    setSheetSearch("");
    setSheetTopicF("");
    setSheetDiffF("");
    setSheetPlatF("");
    setShowCompletedSheets(true);
  };

  const toggleSection = (secName) => {
    setExpandedSections((prev) => ({ ...prev, [secName]: !prev[secName] }));
  };

  const handleImportSubmit = async (e) => {
    e.preventDefault();
    setImporting(true);
    setImportError("");
    try {
      const payload =
        importMode === "leetcode-studyplan"
          ? { mode: importMode, planUrlOrSlug }
          : importMode === "codeforces-ladder"
          ? {
              mode: importMode,
              minRating: cfMinRating,
              maxRating: cfMaxRating,
              tag: cfTag,
              limit: cfLimit,
            }
          : importMode === "json-url"
          ? { mode: importMode, jsonUrl, customName }
          : { mode: "links", customName, rawText: rawLinksText };

      const res = await apiPost("/sheets/import", payload);
      if (res?.success && res.sheet) {
        setCatalog((prev) => [...prev, res.sheet]);
        setSheetCache((prev) => ({
          ...prev,
          [res.sheet.id]: { meta: res.sheet, problems: res.problems || [], fetchedAt: Date.now() },
        }));
        setProviderFilter("all");
        setSelectedSheet(res.sheet.id);
        setShowImportModal(false);
        setPlanUrlOrSlug("");
        setJsonUrl("");
        setCustomName("");
        setRawLinksText("");
      }
    } catch (err) {
      setImportError(err.message || "Failed to import sheet");
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteCustomSheet = async (e, sheetId) => {
    e.stopPropagation();
    if (!window.confirm("Remove this imported sheet from your account?")) return;
    try {
      await apiDelete(`/sheets/custom/${encodeURIComponent(sheetId)}`);
      setCatalog((prev) => prev.filter((s) => s.id !== sheetId));
      if (selectedSheet === sheetId) setSelectedSheet("all");
    } catch (err) {
      alert(err.message || "Failed to delete sheet");
    }
  };

  const renderProblemRow = (q, displayNum) => {
    const isSolved = isProblemSolved(q);
    const platCode = (q.platform || "LC").toUpperCase();
    const platClass = platCode.toLowerCase();

    return (
      <div key={q.id || q.problemKey} className={`problem-row ${isSolved ? "solved" : ""}`}>
        <div
          className={`prob-check ${isSolved ? "is-solved" : ""}`}
          data-problem-id={q.id}
          onClick={() => toggleSheetProblem(q)}
          title={isSolved ? "Mark unsolved" : "Mark solved"}
        >
          {isSolved && (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="20 6 9 17 4 12" />
            </svg>
          )}
        </div>
        <div className="prob-num">#{displayNum}</div>
        <a href={q.link} target="_blank" rel="noreferrer" className="prob-title">
          {q.title}
        </a>
        <div className="tags-group">
          {viewMode === "flat" && <span className="tag tag-topic">{q.topic}</span>}
          <span className={`tag tag-diff ${(q.difficulty || "medium").toLowerCase()}`}>
            {q.difficulty}
          </span>
          <span className={`tag tag-platform ${platClass}`}>
            <span className={`plat-icon ${platClass}`}></span>
            {PLATFORM_LABELS[platCode] || platCode}
          </span>
          {q.videoLink && (
            <a
              href={q.videoLink}
              target="_blank"
              rel="noreferrer"
              className="sheet-resource-btn"
              title="Watch video explanation"
            >
              ▶ Video
            </a>
          )}
          {q.editorialLink && (
            <a
              href={q.editorialLink}
              target="_blank"
              rel="noreferrer"
              className="sheet-resource-btn"
              title="Read editorial / notes"
            >
              📖 Notes
            </a>
          )}
          <a href={q.link} target="_blank" rel="noreferrer" className="solve-btn">
            Solve &rarr;
          </a>
        </div>
      </div>
    );
  };

  return (
    <div className="practice-sheets-tab">
      <div className="sheets-top-bar">
        <div className="sheets-header">
          <h2>Multi-Platform Practice Sheets</h2>
          <p>Access live curated roadmaps from Striver (TakeUForward), NeetCode, LeetCode &amp; Codeforces in one place.</p>
        </div>

        <div className="sheets-top-actions">
          <button
            id="btn-open-import-sheet"
            className="sheet-import-btn"
            onClick={() => {
              setImportError("");
              setShowImportModal(true);
            }}
          >
            <span>+</span> Import External Sheet
          </button>
        </div>
      </div>

      {/* Provider Filter Pills */}
      <div className="sheet-provider-bar">
        {PROVIDER_FILTERS.map((pf) => (
          <button
            key={pf.key}
            className={`sheet-provider-pill ${providerFilter === pf.key ? "active" : ""}`}
            onClick={() => setProviderFilter(pf.key)}
          >
            {pf.label}
          </button>
        ))}
      </div>

      {/* Sheet Selector Cards */}
      <div className="sheets-selector-grid">
        {loadingCatalog && catalog.length <= 1 ? (
          <div className="sheet-card-skeleton">Loading external sheets catalog...</div>
        ) : (
          visibleCatalog.map((s) => {
            const isSelected = s.id === activeMeta.id;
            const cached = sheetCache[s.id]?.problems;
            const qCount = cached ? cached.length : s.approxCount || 0;
            const cardSolved = cached
              ? cached.filter((q) => isProblemSolved(q)).length
              : typeof s.solvedCount === "number"
              ? s.solvedCount
              : null;
            const cardPct = cardSolved !== null && qCount > 0 ? Math.round((cardSolved / qCount) * 100) : 0;

            return (
              <div
                key={s.id}
                className={`sheet-card ${isSelected ? "active" : ""}`}
                data-sheet-id={s.id}
                style={{ "--sheet-color": s.color }}
                onClick={() => setSelectedSheet(s.id)}
              >
                <div className="sheet-card-top">
                  <div
                    className="sheet-icon-wrap"
                    style={{
                      background: `${s.color}22`,
                      border: `1px solid ${s.color}44`,
                    }}
                  >
                    <span className="sheet-icon-emoji">{s.icon}</span>
                  </div>
                  <div className="sheet-card-badges">
                    <span className="sheet-provider-chip">{s.provider}</span>
                    <span
                      className="sheet-tag-badge"
                      style={{
                        color: s.color,
                        background: `${s.color}18`,
                        border: `1px solid ${s.color}33`,
                      }}
                    >
                      {s.tag}
                    </span>
                    {s.isCustom && (
                      <button
                        className="sheet-delete-btn"
                        title="Delete imported sheet"
                        onClick={(e) => handleDeleteCustomSheet(e, s.id)}
                      >
                        ✕
                      </button>
                    )}
                  </div>
                </div>

                <div className="sheet-card-body">
                  <div className="sheet-card-title">{s.name}</div>
                  <p className="sheet-card-desc">{s.desc}</p>
                </div>

                <div className="sheet-card-footer">
                  <div className="sheet-card-progress">
                    <div className="sheet-progress-bar-track">
                      <div
                        className="sheet-progress-bar-fill"
                        style={{ width: `${cardPct}%`, background: s.color }}
                      ></div>
                    </div>
                    <div className="sheet-progress-text">
                      {cardSolved !== null ? (
                        <>
                          <span className="sheet-solved-count" style={{ color: s.color }}>
                            {cardSolved}
                          </span>
                          <span className="sheet-total-count">/ {qCount} solved</span>
                          <span className="sheet-pct-badge" style={{ color: s.color }}>
                            {cardPct}%
                          </span>
                        </>
                      ) : (
                        <>
                          <span className="sheet-total-count">{qCount} problems</span>
                          <span className="sheet-pct-badge" style={{ color: "var(--text-dim)" }}>
                            Click to load →
                          </span>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {isSelected && (
                  <div className="sheet-active-indicator" style={{ background: s.color }}></div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Active Sheet Progress Banner */}
      <div
        className="sheet-active-banner"
        style={{
          borderColor: `${activeMeta.color}44`,
          background: `linear-gradient(135deg, ${activeMeta.color}18, ${activeMeta.color}05)`,
        }}
      >
        <div className="sheet-banner-left">
          <div className="sheet-banner-icon-title">
            <span className="sheet-banner-emoji">{activeMeta.icon}</span>
            <div>
              <div className="sheet-banner-title-row">
                <h3>{activeMeta.name}</h3>
                <span className="sheet-provider-chip">{activeMeta.provider}</span>
              </div>
              <p>{activeMeta.desc}</p>
              <div className="sheet-banner-actions">
                {activeMeta.sourceUrl && (
                  <a
                    href={activeMeta.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="sheet-source-link"
                  >
                    Open Original on {activeMeta.provider} ↗
                  </a>
                )}
                {activeMeta.id !== "all" && !activeMeta.isCustom && (
                  <button
                    className="sheet-sync-btn"
                    onClick={() => loadSheetData(activeMeta.id, true)}
                    disabled={loadingSheet}
                  >
                    {loadingSheet ? "Syncing..." : "↻ Refresh Live Sheet"}
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="sheet-banner-right">
          <div className="sheet-progress-ring-wrap">
            <svg className="progress-ring" width="72" height="72" viewBox="0 0 72 72">
              <circle cx="36" cy="36" r="28" fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="6" />
              <circle
                cx="36"
                cy="36"
                r="28"
                fill="none"
                stroke={activeMeta.color}
                strokeWidth="6"
                strokeLinecap="round"
                strokeDasharray={2 * Math.PI * 28}
                strokeDashoffset={2 * Math.PI * 28 * (1 - pct / 100)}
                style={{
                  transform: "rotate(-90deg)",
                  transformOrigin: "36px 36px",
                  transition: "stroke-dashoffset 0.8s ease",
                }}
              />
              <text x="36" y="40" textAnchor="middle" fill="white" fontSize="14" fontWeight="700" fontFamily="inherit">
                {pct}%
              </text>
            </svg>
          </div>
          <div className="sheet-progress-box">
            <span className="sheet-progress-num" style={{ color: activeMeta.color }}>
              {sheetSolvedCount}
            </span>
            <span className="sheet-progress-denom">/ {totalCount}</span>
            <span className="sheet-progress-lbl">Problems Solved</span>
          </div>
        </div>
      </div>

      {/* Active Sheet Solid Progress Line */}
      <div className="sheet-solid-progress-wrap">
        <div className="sheet-solid-progress-track">
          <div
            className="sheet-solid-progress-fill"
            style={{ width: `${pct}%`, background: activeMeta.color || "#F97316" }}
          />
        </div>
      </div>

      {/* Filters */}
      <div className="filters-container">
        <input
          type="text"
          id="sheet-filter-search"
          className="search-input"
          placeholder={`Search in ${activeMeta.name}...`}
          value={sheetSearch}
          onChange={(e) => setSheetSearch(e.target.value)}
        />
        <select
          id="sheet-filter-topic"
          className="filter-select"
          value={sheetTopicF}
          onChange={(e) => setSheetTopicF(e.target.value)}
        >
          <option value="">All Sections / Topics ({sheetTopics.length})</option>
          {sheetTopics.map((t) => (
            <option key={t} value={t}>{t}</option>
          ))}
        </select>
        <select
          id="sheet-filter-diff"
          className="filter-select"
          value={sheetDiffF}
          onChange={(e) => setSheetDiffF(e.target.value)}
        >
          <option value="">All Difficulties</option>
          <option value="Easy">Easy</option>
          <option value="Medium">Medium</option>
          <option value="Hard">Hard</option>
        </select>
        {sheetPlatforms.length > 1 && (
          <select
            className="filter-select"
            value={sheetPlatF}
            onChange={(e) => setSheetPlatF(e.target.value)}
          >
            <option value="">All Platforms</option>
            {sheetPlatforms.map((p) => (
              <option key={p} value={p}>{PLATFORM_LABELS[p] || p}</option>
            ))}
          </select>
        )}
        <label className="filter-checkbox">
          <input
            type="checkbox"
            id="sheet-filter-show-completed"
            checked={showCompletedSheets}
            onChange={(e) => setShowCompletedSheets(e.target.checked)}
          />
          Show Completed
        </label>
        <button
          id="btn-sheet-reset-filters"
          className="reset-filters-btn"
          onClick={resetSheetFilters}
        >
          Reset
        </button>
      </div>

      {/* Stats + View Mode Row */}
      <div className="sheet-results-meta">
        <span className="sheet-results-count">
          Showing <strong>{filtered.length}</strong> problems
        </span>

        <div className="sheet-view-toggle">
          <button
            className={`sheet-view-btn ${viewMode === "grouped" ? "active" : ""}`}
            onClick={() => setViewMode("grouped")}
          >
            By Section
          </button>
          <button
            className={`sheet-view-btn ${viewMode === "flat" ? "active" : ""}`}
            onClick={() => setViewMode("flat")}
          >
            Flat List
          </button>
        </div>

        <div className="sheet-diff-pills">
          <span className="diff-pill easy">
            {filtered.filter((q) => q.difficulty === "Easy").length} Easy
          </span>
          <span className="diff-pill medium">
            {filtered.filter((q) => q.difficulty === "Medium").length} Med
          </span>
          <span className="diff-pill hard">
            {filtered.filter((q) => q.difficulty === "Hard").length} Hard
          </span>
        </div>
      </div>

      {/* Loading / Error / Problems List */}
      {loadingSheet && sheetQuestions.length === 0 ? (
        <div className="sheet-loading-box">
          <div className="app-loading-spinner"></div>
          <p>Fetching {activeMeta.name} from {activeMeta.provider}...</p>
        </div>
      ) : sheetError && sheetQuestions.length === 0 ? (
        <div className="sheet-error-box">
          <p>⚠️ {sheetError}</p>
          <button className="btn-secondary" onClick={() => loadSheetData(activeMeta.id, true)}>
            Retry Fetch
          </button>
        </div>
      ) : filtered.length === 0 ? (
        <div className="empty-state">
          <p>No questions match your filters in this sheet.</p>
        </div>
      ) : viewMode === "grouped" ? (
        <div
          className="problems-accordion-container"
          style={{ display: "flex", flexDirection: "column", gap: "8px", marginTop: "12px" }}
        >
          {groupedSections.map(([sectionName, sectionProblems]) => {
            const secSolved = sectionProblems.filter((q) => isProblemSolved(q)).length;
            const secTotal = sectionProblems.length;
            const secPct = secTotal > 0 ? Math.round((secSolved / secTotal) * 100) : 0;
            const isExpanded = Boolean(expandedSections[sectionName]);

            return (
              <div
                key={sectionName}
                className={`topic-accordion ${isExpanded ? "expanded" : ""}`}
              >
                <div
                  className="topic-accordion-header"
                  onClick={() => toggleSection(sectionName)}
                >
                  <div className="ta-progress-track">
                    <div
                      className="ta-progress"
                      style={{ width: `${secPct}%`, background: activeMeta.color || "#F97316" }}
                    />
                  </div>
                  <div className="ta-header-content">
                    <div className="ta-left">
                      <span className="ta-topic-name">{sectionName}</span>
                      <span
                        className={`ta-stats ${
                          secSolved === secTotal && secTotal > 0 ? "completed" : ""
                        }`}
                      >
                        {secSolved} / {secTotal}
                      </span>
                    </div>
                    <span className={`ta-chevron ${isExpanded ? "rotated" : ""}`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </span>
                  </div>
                </div>

                {isExpanded && (
                  <div className="topic-accordion-content">
                    <div className="problems-list">
                      {sectionProblems.map((q, idx) => renderProblemRow(q, idx + 1))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="problems-list" style={{ marginTop: "12px" }}>
          {filtered.map((q, idx) => renderProblemRow(q, idx + 1))}
        </div>
      )}

      {/* ─── IMPORT EXTERNAL SHEET MODAL ─── */}
      {showImportModal && (
        <div className="sheet-modal-overlay" onClick={() => setShowImportModal(false)}>
          <div className="sheet-modal-card" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-modal-header">
              <div>
                <h3>Import Sheet from External Platform</h3>
                <p>Pull any LeetCode Study Plan, Codeforces Rating Ladder, JSON feed, or custom links.</p>
              </div>
              <button className="sheet-modal-close" onClick={() => setShowImportModal(false)}>✕</button>
            </div>

            <div className="sheet-import-tabs">
              {[
                { key: "leetcode-studyplan", label: "LeetCode Study Plan" },
                { key: "codeforces-ladder", label: "Codeforces Ladder" },
                { key: "json-url", label: "External JSON URL" },
                { key: "links", label: "Paste Links / List" },
              ].map((t) => (
                <button
                  key={t.key}
                  type="button"
                  className={`sheet-import-tab ${importMode === t.key ? "active" : ""}`}
                  onClick={() => {
                    setImportMode(t.key);
                    setImportError("");
                  }}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <form className="sheet-import-form" onSubmit={handleImportSubmit}>
              {importMode === "leetcode-studyplan" && (
                <>
                  <label className="sheet-form-label">
                    LeetCode Study Plan URL or Slug
                    <input
                      type="text"
                      className="sheet-form-input"
                      placeholder="e.g. https://leetcode.com/studyplan/dynamic-programming/ or graph-theory"
                      value={planUrlOrSlug}
                      onChange={(e) => setPlanUrlOrSlug(e.target.value)}
                      required
                    />
                  </label>
                  <div className="sheet-presets-row">
                    <span>Popular plans:</span>
                    {LC_PRESETS.map((p) => (
                      <button
                        key={p.slug}
                        type="button"
                        className="sheet-preset-chip"
                        onClick={() => setPlanUrlOrSlug(p.slug)}
                      >
                        {p.label}
                      </button>
                    ))}
                  </div>
                </>
              )}

              {importMode === "codeforces-ladder" && (
                <div className="sheet-form-grid">
                  <label className="sheet-form-label">
                    Min Rating
                    <input
                      type="number"
                      min="800"
                      max="3500"
                      step="100"
                      className="sheet-form-input"
                      value={cfMinRating}
                      onChange={(e) => setCfMinRating(e.target.value)}
                    />
                  </label>
                  <label className="sheet-form-label">
                    Max Rating
                    <input
                      type="number"
                      min="800"
                      max="3500"
                      step="100"
                      className="sheet-form-input"
                      value={cfMaxRating}
                      onChange={(e) => setCfMaxRating(e.target.value)}
                    />
                  </label>
                  <label className="sheet-form-label">
                    Topic Tag (optional)
                    <input
                      type="text"
                      className="sheet-form-input"
                      placeholder="e.g. dp, graphs, greedy, binary search"
                      value={cfTag}
                      onChange={(e) => setCfTag(e.target.value)}
                    />
                  </label>
                  <label className="sheet-form-label">
                    Problem Count
                    <input
                      type="number"
                      min="10"
                      max="150"
                      className="sheet-form-input"
                      value={cfLimit}
                      onChange={(e) => setCfLimit(e.target.value)}
                    />
                  </label>
                </div>
              )}

              {importMode === "json-url" && (
                <>
                  <label className="sheet-form-label">
                    Sheet Name
                    <input
                      type="text"
                      className="sheet-form-input"
                      placeholder="e.g. Company Prep Sheet"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      required
                    />
                  </label>
                  <label className="sheet-form-label">
                    Public JSON URL
                    <input
                      type="url"
                      className="sheet-form-input"
                      placeholder="https://raw.githubusercontent.com/.../sheet.json"
                      value={jsonUrl}
                      onChange={(e) => setJsonUrl(e.target.value)}
                      required
                    />
                  </label>
                </>
              )}

              {importMode === "links" && (
                <>
                  <label className="sheet-form-label">
                    Sheet Name
                    <input
                      type="text"
                      className="sheet-form-input"
                      placeholder="e.g. My Interview Sprint"
                      value={customName}
                      onChange={(e) => setCustomName(e.target.value)}
                      required
                    />
                  </label>
                  <label className="sheet-form-label">
                    Paste Problem URLs (one per line, or <code>Title | URL | Difficulty | Topic</code>)
                    <textarea
                      rows="6"
                      className="sheet-form-textarea"
                      placeholder={"https://leetcode.com/problems/two-sum/\nhttps://codeforces.com/problemset/problem/282/A\nLRU Cache | https://leetcode.com/problems/lru-cache/ | Medium | Design"}
                      value={rawLinksText}
                      onChange={(e) => setRawLinksText(e.target.value)}
                      required
                    />
                  </label>
                </>
              )}

              {importError && <div className="sheet-import-error">⚠️ {importError}</div>}

              <div className="sheet-import-actions">
                <button
                  type="button"
                  className="btn-secondary"
                  onClick={() => setShowImportModal(false)}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="sheet-import-submit"
                  disabled={importing}
                >
                  {importing ? "Fetching Sheet..." : "Import Sheet"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
