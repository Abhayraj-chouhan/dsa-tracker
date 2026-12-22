# DSA Tracker

An **AI-Powered Multi-Platform Coding Progress & DSA Intelligence Dashboard** built with React, Vite, Node.js, Express, PostgreSQL, Firebase Authentication, and the Google Gemini API. Track curated problem sheets, sync live stats across LeetCode, GeeksforGeeks, and Codeforces, review time-filtered question history, and get personalized weak-topic diagnostics and a 7-day improvement plan.

---

## Features

### 1. Curated Problem Tracker (250 Problems · 17 Topics)
- **250 Master Questions** organized across 17 core DSA topics (Arrays, Strings, Linked List, Stack & Queue, Binary Search, Sorting, Recursion & Backtracking, Trees, Binary Search Tree, Heaps, Hashing, Graphs, Dynamic Programming, Greedy, Tries, Bit Manipulation, Math & Number Theory).
- **Topic Progress Accordions**: Collapsed-by-default topic cards with solid top progress indicators, solved counts, and keyword/topic/difficulty/platform filtering.
- **Topic Stats Tab**: Per-topic completion overview across all 17 categories.

### 2. Multi-Platform Practice Sheets & External Importer
- **Built-in Live Platform Sheets**:
  - **Striver (TakeUForward)**: Striver's SDE Sheet (191), Striver's A2Z DSA Sheet (455), Striver's 79 Sheet (79), Striver's CP Sheet (298 Codeforces problems).
  - **NeetCode**: NeetCode 150, Blind 75, NeetCode All (450) with video links.
  - **LeetCode Study Plans**: Top Interview 150, LeetCode 75 (fetched live via LeetCode GraphQL).
  - **Master Curated 250**: Built-in curated problem bank.
- **Import External Sheets**: Pull any LeetCode Study Plan URL/slug, generate a Codeforces rating ladder by rating range and tag, import an external JSON URL, or paste custom problem URLs.
- **Manual Tracking & Unified Progress**: Problems matching the curated 250 bank share solved state with `user_progress`, while external sheet items persist in `sheet_progress` in PostgreSQL.

### 3. AI DSA Intelligence (Gemini API)
- **Topic Proficiency Scoring (0–100)**: Calculates real scores across all 17 DSA topics from PostgreSQL progress, live LeetCode `tagProblemCounts`, GeeksforGeeks solved stats, difficulty rigor, and submission acceptance rates without fabricating data.
- **Gemini AI Diagnosis & 7-Day Plan**: Uses `GOOGLE_API_KEY` / `GEMINI_API_KEY` server-side to explain weak-topic bottlenecks, surface actionable coaching recommendations, and build a tailored 7-day improvement plan (with a deterministic statistical fallback when no API key is configured).
- **Interactive Charts & Verified Recommendations**: Visualizes topic proficiency and platform difficulty breakdowns with Recharts, recommends unsolved problems for weak topics, verifies solves against LeetCode's recent Accepted submissions (`POST /api/intelligence/verify-solve`), and supports 1-click Undo.

### 4. Live Coding Profiles, Heatmaps & Contests
- **Linked Profiles**: Connect LeetCode, Codeforces, and GeeksforGeeks handles (accepts usernames or full profile URLs), scoped per authenticated user.
- **365-Day Activity Heatmap & Streaks**: Aggregated submission calendar, current/max streak tracking, and Easy/Medium/Hard distribution.
- **Contest Analytics**: Rating history charts, peak/current ratings, and attended contest counts for LeetCode and Codeforces.

### 5. Question History & Analytics
- **Cross-Platform Solved History**: Merges curated tracker solves, external sheet solves, and logged submissions.
- **Time-Period Filtering & Pie Chart**: Filter history by `1 Month`, `2 Months`, `3 Months`, `6 Months`, `1 Year`, or `All Time`, with a live SVG difficulty donut chart (`Easy` / `Medium` / `Hard`), platform counters, search, and sorting.

### 6. Resilient Hybrid Sync & Authentication
- **Firebase Authentication**: GitHub OAuth sign-in on the frontend with RS256 Firebase ID token verification in Express middleware (`backend/src/middleware/auth.js`).
- **Local-First + PostgreSQL**: Instant `localStorage` responsiveness merged cleanly with PostgreSQL persistence (`users`, `user_progress`, `platform_connections`, `platform_stats_cache`, `sheet_progress`, `custom_sheets`, `logged_submissions`, `ai_intelligence_reports`).

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, Vite, Recharts, Chart.js, Custom CSS (Linear Dark UI) |
| **Backend** | Node.js, Express.js, Helmet, CORS, Morgan, dotenv |
| **Authentication** | Firebase Authentication (GitHub OAuth) + RS256 JWT Verification |
| **Database** | PostgreSQL (`pg` connection pooling) |
| **AI & External APIs** | Google Gemini API, LeetCode GraphQL API, Codeforces API, GeeksforGeeks APIs, TakeUForward & NeetCode JSON feeds |

---

## Project Structure

```text
dsa_trackerss/
├── frontend/                           # React + Vite SPA
│   ├── src/
│   │   ├── components/
│   │   │   ├── AIIntelligence.jsx      # AI DSA Intelligence dashboard & 7-day plan
│   │   │   ├── AuthPage.jsx            # GitHub OAuth sign-in view
│   │   │   ├── Contests.jsx            # Contest rating history & stats
│   │   │   ├── Header.jsx              # Header stats, progress bar & navigation tabs
│   │   │   ├── PracticeSheets.jsx      # Multi-platform sheets & external importer
│   │   │   ├── ProblemList.jsx         # 250 curated problems grouped by topic
│   │   │   ├── Profiles.jsx            # Linked LC/CF/GFG profiles & 365-day heatmap
│   │   │   ├── SubmissionHistory.jsx   # Time-filtered history & difficulty pie chart
│   │   │   └── TopicStats.jsx          # Per-topic progress cards
│   │   ├── data/questions.jsx          # 250 curated problems across 17 topics
│   │   ├── api-react.jsx               # Platform stats client & fallbacks
│   │   ├── apiClient.jsx               # Authenticated /api HTTP wrapper
│   │   ├── auth-react.jsx              # Firebase auth listeners
│   │   ├── firebaseConfig.jsx          # Firebase initialization
│   │   ├── storage-react.jsx           # User-scoped localStorage helpers
│   │   ├── App.jsx                     # Root app state & tab routing
│   │   └── App.css                     # Core styles & responsive breakpoints
│   ├── .env.example
│   ├── index.html
│   ├── package.json
│   └── vite.config.js                  # Vite dev proxy (/api -> localhost:3001)
│
├── backend/                            # Node.js + Express REST API
│   ├── src/
│   │   ├── data/curatedProblems.js     # Curated 250 problem bank & slug/title matcher
│   │   ├── db/setup.js                 # PostgreSQL database & table setup script
│   │   ├── middleware/auth.js          # Firebase RS256 token verification
│   │   ├── routes/
│   │   │   ├── auth.routes.js          # User upsert & initial data sync
│   │   │   ├── intelligence.routes.js  # AI DSA Intelligence & solve verification
│   │   │   ├── platforms.routes.js     # Profile connections & cached stats
│   │   │   ├── progress.routes.js      # Problem toggle, sync & reset
│   │   │   ├── proxy.routes.js         # LeetCode, Codeforces & GFG proxy routes
│   │   │   ├── sheets.routes.js        # Multi-platform sheets & custom imports
│   │   │   └── submissions.routes.js   # Unified question history endpoints
│   │   ├── services/
│   │   │   ├── dsaIntelligence.js      # Topic proficiency scoring & recommendations
│   │   │   ├── geminiAdvisor.js        # Gemini API integration & fallback engine
│   │   │   ├── platformFetcher.js      # LC GraphQL, CF & GFG fetchers
│   │   │   ├── sheetFetcher.js         # Striver, NeetCode, LC & CF sheet fetchers
│   │   │   └── sheetSync.js            # Platform-to-sheet matching helpers
│   │   ├── db.js                       # PostgreSQL pool helper
│   │   └── index.js                    # Express server bootstrap
│   ├── .env.example
│   └── package.json
│
├── package.json                        # Root workspace scripts
├── .gitignore
├── README.md
└── SETUP_AUTH.md                       # Firebase & GitHub OAuth setup guide
```

---

## Getting Started

### Prerequisites
- **Node.js** (v18+ recommended)
- **npm** (v9+)
- **PostgreSQL** database

### Installation

```bash
npm run install:all
```

### Environment Setup

1. **Frontend (`frontend/.env`)** — copy from `frontend/.env.example`:
   ```env
   VITE_FIREBASE_API_KEY=your-api-key-here
   VITE_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
   VITE_FIREBASE_PROJECT_ID=your-project-id
   ```
   *(See [SETUP_AUTH.md](SETUP_AUTH.md) for Firebase & GitHub OAuth setup.)*

2. **Backend (`backend/.env`)** — copy from `backend/.env.example`:
   ```env
   PORT=3001
   DATABASE_URL=postgresql://username:password@localhost:5432/dsa_tracker
   FIREBASE_PROJECT_ID=your-firebase-project-id
   GOOGLE_API_KEY=your-google-api-key
   GEMINI_MODEL=gemini-3-flash-preview
   ```
   *(Either `GOOGLE_API_KEY` or `GEMINI_API_KEY` is supported. If omitted, AI DSA Intelligence runs in statistical analysis mode.)*

3. **Initialize PostgreSQL Tables**:
   ```bash
   npm run db:setup
   ```

### Running Locally

From the workspace root:

```bash
# Run both frontend (http://localhost:5173) and backend (http://localhost:3001)
npm run dev:all
```

Or run separately:

```bash
npm run dev:backend
npm run dev:frontend
```

### Production Build

```bash
npm run build
```

Compiled frontend assets are output to `frontend/dist/`.

---

## Backend API Endpoints

### Public / Proxy
- `GET /api/health` — Server health check
- `POST /api/proxy/leetcode/graphql` — Server-side LeetCode GraphQL proxy
- `GET /api/proxy/codeforces/*` — Server-side Codeforces API proxy
- `GET /api/proxy/gfg/:username` — Server-side GeeksforGeeks stats proxy

### Authenticated (Firebase Bearer Token)
- `POST /api/auth/sync` — Upsert user and return solved IDs, linked handles, and cached stats
- `GET /api/progress` · `POST /api/progress/toggle` · `POST /api/progress/sync` · `POST /api/progress/reset` — Curated problem progress CRUD
- `GET /api/platforms` · `POST /api/platforms/connect` · `DELETE /api/platforms/:platform` · `GET /api/platforms/:platform/stats` — Platform profile management
- `GET /api/sheets/catalog` · `GET /api/sheets/:sheetId` · `POST /api/sheets/progress/toggle` · `POST /api/sheets/import` · `DELETE /api/sheets/custom/:sheetId` — Multi-platform practice sheets & custom imports
- `GET /api/submissions/history` · `GET /api/submissions` · `POST /api/submissions/log` · `DELETE /api/submissions/:id` — Question history & submission logs
- `GET /api/intelligence` · `POST /api/intelligence/analyze` · `POST /api/intelligence/verify-solve` — AI DSA Intelligence diagnostics, Gemini 7-day plan, and LeetCode solve verification

---

## License

Distributed under the MIT License.
