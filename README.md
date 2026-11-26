# SysPulse — Centralized Logging & System Health Monitoring System

> Full-stack infrastructure monitoring platform — Node.js Agent · Express Backend · React Dashboard

SysPulse collects real CPU, RAM, disk, and network metrics from monitored machines, streams them to a React dashboard over WebSocket, generates threshold-based alerts, and provides a safe diagnostic command interface.

---

## ✨ Key Features

| Feature | Description |
|---------|-------------|
| **Real System Metrics** | Genuine CPU (per-core), RAM, multi-volume disk, disk I/O rates, network throughput, TCP latency, uptime |
| **Cross-Platform Agent** | Works on Windows 10/11 and macOS (Intel & Apple Silicon) |
| **Live Log Streaming** | Application log file tailing + Windows Event Log + macOS Unified Log |
| **Persistent Alert Thresholds** | Stored in MongoDB — survive backend restarts |
| **Alert Lifecycle** | `ACTIVE` → `ACKNOWLEDGED` → `RESOLVED`, with who acknowledged/resolved and when |
| **Safe Diagnostic Commands** | Allowlisted only: `HEALTH_REPORT`, `AGENT_STATUS`, `CPU_TEST_START`, `CPU_TEST_STOP`, `LOG_DIAGNOSTICS` |
| **Role-Based Access** | `admin` (full control) · `viewer` (read-only) |
| **Authenticated WebSocket** | JWT-verified Socket.IO connections — no unauthenticated telemetry access |
| **Stale Data Indicators** | Dashboard clearly shows when data is stale after disconnect |
| **7-Day Data Retention** | Auto-purge via MongoDB TTL indexes on metrics and logs |

---

## 📋 Prerequisites

| Requirement | Version |
|-------------|---------|
| Node.js | v18.0.0 or higher |
| npm | v9.0.0 or higher |
| MongoDB | Atlas cluster **or** local `mongod` instance |

---

## 📁 Project Structure

```
SysPulse/
├── backend/          # Express REST API + Socket.IO + Mongoose
│   ├── config/       # Database connection
│   ├── controllers/  # Route handlers
│   ├── middleware/   # Auth, agent validation, input validation
│   ├── models/       # Mongoose schemas
│   ├── routes/       # API route definitions
│   ├── scripts/      # Database seed
│   ├── services/     # Business logic
│   ├── sockets/      # Socket.IO server
│   ├── .env.example  # ← Copy to .env and configure
│   └── server.js
├── frontend/         # React 18 + Vite + Tailwind CSS
│   ├── src/
│   │   ├── components/
│   │   ├── context/  # AuthContext, SocketContext
│   │   ├── pages/
│   │   └── services/ # Axios API client
│   ├── .env.example  # ← Copy to .env and configure
│   └── vite.config.js
├── agent/            # Lightweight Node.js monitoring daemon
│   ├── collectors/   # metrics.js, applicationLogs.js, windowsEvents.js, macosLogs.js
│   ├── communication/ # heartbeat.js, sender.js, commandPoller.js
│   ├── utils/        # logger.js, systemInfo.js, cpuStress.js
│   ├── .env.example  # ← Copy to .env and configure
│   └── main.js
└── docs/
    └── ARCHITECTURE.md
```

---

## ⚙️ Configuration

**Step 1 — Copy all example files:**

```bash
# macOS / Linux
cp backend/.env.example backend/.env
cp agent/.env.example agent/.env
cp frontend/.env.example frontend/.env
```

```powershell
# Windows PowerShell
Copy-Item backend\.env.example backend\.env
Copy-Item agent\.env.example agent\.env
Copy-Item frontend\.env.example frontend\.env
```

**Step 2 — Edit `backend/.env`** with your MongoDB URI and generate secure secrets:

```env
PORT=5001
NODE_ENV=development
MONGODB_URI=mongodb+srv://YOUR_USER:YOUR_PASSWORD@cluster0.mongodb.net/syspulse?retryWrites=true&w=majority
JWT_SECRET=<generate: node -e "console.log(require('crypto').randomBytes(64).toString('hex'))">
JWT_EXPIRES_IN=24h
AGENT_API_KEY=<generate: node -e "console.log(require('crypto').randomBytes(32).toString('hex'))">
CORS_ORIGIN=http://localhost:5173
ADMIN_PASSWORD=Admin@SysPulse2026
VIEWER_PASSWORD=Viewer@SysPulse2026
```

**Step 3 — Edit `agent/.env`** — paste the same `AGENT_API_KEY` and choose a machine ID:

```env
BACKEND_URL=http://localhost:5001
AGENT_API_KEY=<same key as backend>
MACHINE_ID=my-machine-01
METRICS_INTERVAL_MS=5000
HEARTBEAT_INTERVAL_MS=15000
COMMAND_POLL_INTERVAL_MS=3000
LATENCY_ENDPOINT=8.8.8.8
APP_LOG_PATH=./sample-app.log
```

**Step 4 — `frontend/.env`** (defaults are usually correct):

```env
VITE_API_URL=http://localhost:5001/api
VITE_SOCKET_URL=http://localhost:5001
```

---

## 🚀 Running the System

Open **3 separate terminals** in the `SysPulse/` directory.

### macOS

```bash
# Terminal 1 — Backend
cd backend
npm install
npm start
```

```bash
# Terminal 2 — Frontend
cd frontend
npm install
npm run dev
# Open: http://localhost:5173
```

```bash
# Terminal 3 — Agent
cd agent
npm install
node main.js
```

### Windows (PowerShell / Command Prompt)

```powershell
# Terminal 1 — Backend
cd backend
npm install
npm start
```

```powershell
# Terminal 2 — Frontend
cd frontend
npm install
npm run dev
# Open: http://localhost:5173
```

```powershell
# Terminal 3 — Agent
cd agent
npm install
node main.js
```

> **Windows Note:** Windows Event Log collection requires PowerShell to be available. It is suppressed gracefully if permissions are insufficient.

> **macOS Note:** macOS system log collection via the `log` command may require the terminal to have Full Disk Access in System Preferences → Privacy & Security.

---

## 🔑 Default Login Credentials

| Role | Username | Password | Access |
|------|----------|----------|--------|
| **Admin** | `admin` | `Admin@SysPulse2026` | Full access: thresholds, commands, alert management |
| **Viewer** | `viewer` | `Viewer@SysPulse2026` | Read-only: metrics, logs, alerts |

> ⚠️ Change these passwords via `ADMIN_PASSWORD` / `VIEWER_PASSWORD` in `backend/.env` before the first run, or update them manually in MongoDB after seeding.

---

## 🧪 Testing the System

### 1. Verify Live Telemetry
Log in at `http://localhost:5173` → **Overview**. You should see real CPU%, RAM%, disk volumes, and network metrics streaming every 5 seconds.

### 2. Test Log Ingestion

**macOS:**
```bash
echo "[$(date -u +%Y-%m-%dT%H:%M:%SZ)] ERROR: Payment gateway handshake failed" >> agent/sample-app.log
```

**Windows PowerShell:**
```powershell
Add-Content -Path agent\sample-app.log -Value "[$(Get-Date -Format o)] ERROR: Payment gateway handshake failed"
```

Within 5 seconds, the log entry will appear in the **Logs** page and **Overview** live feed.

### 3. Test CPU Stress Alert
Navigate to **Settings** → select your machine → click **CPU_TEST_START**.  
The agent runs a bounded 15-second CPU workload. After 3 consecutive high readings, a `CPU_CRITICAL` alert fires.

### 4. Test Disconnection & Heartbeat Recovery
Stop the agent (`Ctrl+C`). After 45 seconds, the backend marks the machine `OFFLINE`, an `AGENT_OFFLINE` alert fires, and the dashboard shows "Stale data". Restart the agent to auto-resolve.

### 5. Health Check API
```bash
curl http://localhost:5001/api/health
```

---

## 🔒 Security Notes

- All agent routes require the `x-agent-key` header matching `AGENT_API_KEY` in both `.env` files.
- All dashboard routes require a JWT Bearer token.
- WebSocket connections are JWT-authenticated — unauthenticated clients cannot receive telemetry.
- Login endpoint is rate-limited to 10 attempts per 15 minutes per IP.
- CORS is strictly enforced to `CORS_ORIGIN` only.
- No arbitrary shell execution — only 5 allowlisted diagnostic commands.

---

## 🛠️ Troubleshooting

| Problem | Solution |
|---------|----------|
| `Missing required environment variables` | Copy `.env.example` to `.env` and fill in all values |
| Backend exits immediately | Check that `MONGODB_URI`, `JWT_SECRET`, `AGENT_API_KEY` are set in `backend/.env` |
| Agent exits immediately | Check that `BACKEND_URL`, `AGENT_API_KEY`, `MACHINE_ID` are set in `agent/.env` |
| `Unauthorized: invalid or missing agent API key` | Ensure `AGENT_API_KEY` matches exactly in `backend/.env` and `agent/.env` |
| Dashboard shows "Stale data" | Agent is not running or backend is unreachable — check agent terminal |
| Login fails with 503 | Database connection is still being established — wait 5 seconds and retry |
| Socket connection error | Check that `VITE_SOCKET_URL` matches the backend port in `frontend/.env` |
| macOS disk data missing | Try running `npm install systeminformation --save` in `agent/` to update the package |
| Windows Event Log empty | Agent may need to run as Administrator for full Event Log access |

---

## 🗄️ Data Retention

| Collection | TTL |
|------------|-----|
| Metrics | 7 days (MongoDB TTL index) |
| Logs | 7 days (MongoDB TTL index) |
| Alerts | Never automatically deleted |
| Commands | Never automatically deleted |
| Settings | Persistent (no TTL) |

---

## 📡 API Endpoints Reference

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/api/health` | None | Backend health check |
| `POST` | `/api/auth/login` | None | Authenticate user |
| `GET` | `/api/auth/me` | JWT | Get current user |
| `GET` | `/api/machines` | JWT | List registered machines |
| `GET` | `/api/metrics/latest` | JWT | Latest metric reading |
| `GET` | `/api/metrics/history` | JWT | Historical metrics |
| `GET` | `/api/logs` | JWT | Paginated logs |
| `GET` | `/api/alerts` | JWT | Paginated alerts |
| `PATCH` | `/api/alerts/:id/acknowledge` | JWT (admin) | Acknowledge alert |
| `PATCH` | `/api/alerts/:id/resolve` | JWT (admin) | Resolve alert |
| `GET` | `/api/settings/thresholds` | JWT | Get alert thresholds |
| `PUT` | `/api/settings/thresholds` | JWT (admin) | Update & persist thresholds |
| `POST` | `/api/commands` | JWT (admin) | Dispatch diagnostic command |
| `GET` | `/api/commands` | JWT | List command history |
| `POST` | `/api/agent/heartbeat` | Agent Key | Agent heartbeat |
| `GET` | `/api/agent/commands/pending` | Agent Key | Poll pending commands |
| `PATCH` | `/api/agent/commands/:id/result` | Agent Key | Report command result |
| `POST` | `/api/metrics` | Agent Key | Submit metric reading |
| `POST` | `/api/logs/batch` | Agent Key | Submit log batch |

---

## ⚡ Known Limitations

1. **JWT token invalidation**: Tokens cannot be server-side invalidated before expiry. Logout only removes the client-side token.
2. **macOS log collection**: The `log show` command may produce no results without Full Disk Access permission.
3. **Windows Event Log**: Full event log access may require running the agent as Administrator.
4. **Single-node design**: Designed for one monitored machine per agent instance. Multiple agents with different `MACHINE_ID` values are supported.
5. **In-memory CPU breach counter**: The consecutive-readings counter resets on backend restart — a CPU critical alert will require 3 fresh consecutive readings after restart.

---

*SysPulse — 5th Semester B.Tech CSE Project*
