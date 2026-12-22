# DSA Tracker

A modern, full-stack Data Structures and Algorithms tracking platform built to help software engineers prepare systematically for technical interviews. The app combines curated problem sheets, live competitive programming platform integrations (LeetCode, Codeforces, GeeksforGeeks), interactive contest rating analytics, and activity heatmaps into a single unified dashboard.

---

## Features  

### 1. Curated Problem Practice & Sheets
- **250+ Master Questions**: Structured problem set across 17 fundamental computer science topics (Arrays, Trees, Graphs, DP, Tries, Heaps, etc.).
- **Popular Curated Sheets**: One-click filtering for industry-standard interview preparation sheets:
  - **Blind 75** (Essential high-frequency FAANG questions)
  - **NeetCode 150** (Pattern-based interview preparation)
  - **Striver SDE Sheet** (Top 180 interview problems curated by Raj Vikramaditya)
  - **Love Babbar 450** (Comprehensive DSA Cracker list)
  - **Fraz 250** (Curated sheet for product engineering roles)
- **Deep Filtering & Search**: Instant filtering by keyword, topic, difficulty level (Easy / Medium / Hard), platform, and solved status.
- **Collapsible Topic Sections**: Topic-by-topic progress meters and accordion groupings.

### 2. Live Platform Sync & Profile Analytics
- **Connected Profiles**: Link public handles for **LeetCode**, **Codeforces**, and **GeeksforGeeks**.
- **Live Metric Scraping / API**: Displays solved counts, global ranking, contest ratings, and difficulty breakdowns directly on the dashboard.
- **GitHub-Style Contribution Heatmap**: Visual 365-day submission activity calendar with dynamic intensity levels and streak tracking.

### 3. Contest Performance Analytics
- **Rating History Charts**: Integrated visualization of past LeetCode and Codeforces contest ratings over time.
- **Key Metrics**: Attended contest counts, peak ratings, and current ranks.

### 4. Resilient Hybrid Sync
- **Local-First Architecture**: Changes are instantly reflected locally using `localStorage` so the UI never lags or freezes.
- **Cloud Database Persistence**: Authenticated users sync progress automatically with a PostgreSQL database backed by Firebase Authentication.

### 5. Responsive Design
- Fully responsive dark-themed interface crafted with custom CSS and media queries optimized for desktop, tablet, and mobile devices.

---

## Tech Stack

| Layer | Technologies |
|---|---|
| **Frontend** | React 18, Vite, Chart.js, Recharts, Custom CSS (CSS Variables, Flexbox, CSS Grid) |
| **Backend** | Node.js, Express.js, Helmet, CORS, Morgan, dotenv |
| **Authentication** | Firebase Authentication (GitHub OAuth 2.0 Provider) |
| **Database** | PostgreSQL (`pg` connection pooling) |
| **Data Fetching** | REST APIs, GraphQL (LeetCode API), Cheerio / Web scraping for public coding profiles |

---

## Project Structure

```
dsa-tracker/
├── frontend/                     # React Single Page Application (Vite)
│   ├── public/                   # Static icons & assets
│   ├── src/
│   │   ├── components/           # UI components (Header, ProblemList, PracticeSheets, Contests, Profiles)
│   │   ├── data/                 # Curated question bank and sheet definitions
│   │   ├── api-react.jsx         # Platform integration hooks
│   │   ├── apiClient.jsx         # Authenticated HTTP client wrapper
│   │   ├── auth-react.jsx        # Firebase auth state & login helpers
│   │   ├── firebaseConfig.jsx    # Firebase initialization
│   │   ├── storage-react.jsx     # LocalStorage fallback engine
│   │   ├── App.jsx               # Root application view
│   │   └── App.css               # Core styling & mobile media queries
│   ├── .env.example              # Frontend environment template
│   ├── index.html                # Vite HTML entry point
│   ├── package.json              # Frontend dependencies
│   └── vite.config.js            # Build configuration & dev API proxy
│
├── backend/                      # Node.js + Express REST API Server
│   ├── src/
│   │   ├── db/
│   │   │   └── setup.js          # PostgreSQL schema migration & table bootstrap
│   │   ├── middleware/
│   │   │   └── auth.js           # Firebase JWT token verification middleware
│   │   ├── routes/
│   │   │   ├── auth.routes.js      # User registration & data synchronization
│   │   │   ├── platforms.routes.js # Platform handle linking & cached stats
│   │   │   ├── progress.routes.js  # Problem completion toggle & reset
│   │   │   └── proxy.routes.js     # Server-side proxy for competitive programming platforms
│   │   ├── services/
│   │   │   └── platformFetcher.js  # Scrapers & API clients for LC, CF, GFG
│   │   ├── db.js                 # PostgreSQL client connection pool
│   │   └── index.js              # Express app bootstrap
│   ├── .env.example              # Backend environment template
│   └── package.json              # Backend dependencies
│
├── package.json                  # Root monorepo workspace runner
├── .gitignore                    # Git ignore rules for secrets and build artifacts
├── README.md                     # Project documentation
└── SETUP_AUTH.md                 # Firebase & GitHub OAuth setup walkthrough
```

---

## Getting Started

### Prerequisites

- **Node.js** (v18.0.0 or higher recommended)
- **npm** (v9.0.0 or higher)
- **PostgreSQL** database (local instance or cloud database like Supabase / Render / Neon)

---

### Installation

1. **Clone the repository:**
   ```bash
   git clone https://github.com/your-username/dsa-tracker.git
   cd dsa-tracker
   ```

2. **Install dependencies for all workspaces:**
   ```bash
   npm run install:all
   ```
   *(Or individually inside `frontend/` and `backend/` with `npm install`)*

---

### Environment Setup

#### 1. Frontend Configuration
Create a `.env` file inside the `frontend/` directory:
```bash
cp frontend/.env.example frontend/.env
```

Configure your Firebase client keys in `frontend/.env`:
```env
VITE_FIREBASE_API_KEY=your_firebase_api_key
VITE_FIREBASE_AUTH_DOMAIN=your_project_id.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=your_project_id
```
*(Refer to [SETUP_AUTH.md](SETUP_AUTH.md) for step-by-step instructions on setting up GitHub OAuth with Firebase).*

#### 2. Backend Configuration
Create a `.env` file inside the `backend/` directory:
```bash
cp backend/.env.example backend/.env
```

Configure your server settings in `backend/.env`:
```env
PORT=3001
DATABASE_URL=postgresql://username:password@localhost:5432/dsa_tracker
FIREBASE_PROJECT_ID=your_project_id
```

#### 3. Initialize Database Tables
Run the database migration script to bootstrap the necessary PostgreSQL tables:
```bash
npm run db:setup
```

---

### Running the Application

You can launch the app directly from the root directory or inside individual project folders.

#### Run from the Root:
```bash
# Start frontend only (runs on http://localhost:5173)
npm run dev:frontend

# Start backend only (runs on http://localhost:3001)
npm run dev:backend

# Run both frontend and backend concurrently
npm run dev:all
```

#### Run Separately:

**Terminal 1 (Backend):**
```bash
cd backend
npm run dev
```

**Terminal 2 (Frontend):**
```bash
cd frontend
npm run dev
```

Visit **http://localhost:5173** in your browser.

---

## Production Build

To build the optimized static production bundle for the frontend:

```bash
npm run build
```

The compiled assets will be generated in `frontend/dist/`.

---

## Backend API Endpoints

### Health & Utility
- `GET /api/health` — Server health check
- `GET /api/proxy/leetcode/:username` — Proxied LeetCode user statistics
- `GET /api/proxy/codeforces/:username` — Proxied Codeforces user statistics
- `GET /api/proxy/gfg/:username` — Proxied GeeksforGeeks user statistics

### User & Sync (Authenticated via Firebase Bearer Token)
- `POST /api/auth/sync` — Synchronize user profile, solved problems, and linked handles
- `POST /api/progress/toggle` — Toggle solved status for a specific problem ID
- `POST /api/progress/reset` — Reset all completion history for the user
- `POST /api/progress/sync` — Bulk push local progress array to the database
- `POST /api/platforms/connect` — Link a competitive programming username
- `DELETE /api/platforms/:platform` — Disconnect a competitive programming account

---

## Contributing

Contributions, issues, and feature suggestions are welcome!
Feel free to open an issue or submit a pull request.

1. Fork the Project
2. Create your Feature Branch (`git checkout -b feature/AmazingFeature`)
3. Commit your Changes (`git commit -m 'Add some AmazingFeature'`)
4. Push to the Branch (`git push origin feature/AmazingFeature`)
5. Open a Pull Request

---

## License

Distributed under the MIT License. See `LICENSE` for more information.
