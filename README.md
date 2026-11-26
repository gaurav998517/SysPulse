# SysPulse — Centralized Logging & System Health Monitoring System
> **5th-Semester B.Tech Computer Science Engineering Project**

SysPulse is a full-stack, enterprise-grade, localized infrastructure monitoring and log management platform designed to monitor a Windows computer in real time.

---

## 🚀 Key Features

- **Actual System Telemetry**: Collects genuine CPU utilization (per-core and overall), RAM usage, multi-drive storage (`C:`, `D:`), disk I/O rates, network throughput, TCP latency, and uptime.
- **Incremental Application Log Watcher**: Monitors `sample-app.log` via byte-offset tailing, handling new lines, file rotation, and truncation.
- **Safe Windows Event Log Integration**: Controlled PowerShell queries for Application and System channels with fallback error suppression.
- **Intelligent Alert Engine**:
  - Requires **3 consecutive readings** above 90% for CPU critical alerts to avoid false positives.
  - Configurable RAM and multi-drive storage thresholds.
  - Incident lifecycle: `ACTIVE` ➔ `ACKNOWLEDGED` ➔ `RESOLVED`.
- **Safe Diagnostic Commands**: Allowlisted execution only (`HEALTH_REPORT`, `AGENT_STATUS`, `CPU_TEST_START`, `CPU_TEST_STOP`, `LOG_DIAGNOSTICS`). No arbitrary shell execution.
- **Enterprise Dark Dashboard**: Professional UI inspired by enterprise observability tools (built with React 18, Vite, Tailwind CSS, Recharts, and Lucide icons).
- **Socket.io Real-Time Streaming**: Push updates for metrics, logs, alerts, and node connectivity states.
- **Role-Based Access Control**:
  - **Admin**: Can acknowledge/resolve alerts, change thresholds, and trigger diagnostic commands.
  - **Viewer**: Read-only telemetry access.

---

## 📁 Repository Structure

```text
SysPulse/
├── backend/          # Express REST API + Socket.io + Mongoose Services
├── frontend/         # React 18 + Vite + Tailwind CSS Single Page Application
├── agent/            # Lightweight Node.js Monitoring Daemon
├── docs/             # Architecture Documentation
└── README.md         # Setup and Operational Guide
```

---

## 🛠️ Prerequisites

- **Node.js**: v18.0.0 or higher (Tested on Node v24.13.0)
- **MongoDB**: MongoDB Atlas Connection String or local MongoDB instance

---

## ⚙️ Configuration (.env)

### 1. Backend (`backend/.env`)
Paste your MongoDB Atlas connection string into `backend/.env`:
```env
PORT=5000
NODE_ENV=development
MONGODB_URI=mongodb+srv://<username>:<password>@cluster0.mongodb.net/syspulse?retryWrites=true&w=majority
JWT_SECRET=syspulse_super_secret_jwt_key_2026_college_project
JWT_EXPIRES_IN=24h
AGENT_API_KEY=syspulse_agent_secure_token_987654321
CORS_ORIGIN=http://localhost:5173
```

### 2. Monitoring Agent (`agent/.env`)
```env
BACKEND_URL=http://localhost:5000
AGENT_API_KEY=syspulse_agent_secure_token_987654321
MACHINE_ID=windows-primary-node
METRICS_INTERVAL_MS=5000
HEARTBEAT_INTERVAL_MS=15000
COMMAND_POLL_INTERVAL_MS=3000
LATENCY_ENDPOINT=8.8.8.8
APP_LOG_PATH=./sample-app.log
```

---

## 🚦 How to Run the Complete System

Open 3 separate terminal tabs or windows in `D:\SysPulse`:

### Step 1: Start Backend Server
```bash
cd D:\SysPulse\backend
npm start
```
*The backend connects to MongoDB, seeds initial users, initializes Socket.io, and listens on port 5000.*

### Step 2: Start React Frontend
```bash
cd D:\SysPulse\frontend
npm run dev
```
*Open your browser and navigate to `http://localhost:5173`.*

### Step 3: Start Monitoring Agent
```bash
cd D:\SysPulse\agent
node main.js
```
*The agent discovers your hardware, begins sending metrics every 5s, sends heartbeats every 15s, and watches log files.*

---

## 🔑 Default User Credentials

| Role | Username | Email | Password | Permissions |
| :--- | :--- | :--- | :--- | :--- |
| **Administrator** | `admin` | `admin@syspulse.local` | `Admin@SysPulse2026` | Full Access: Diagnostic Commands, Alert ACK/Resolve, Settings |
| **Viewer** | `viewer` | `viewer@syspulse.local` | `Viewer@SysPulse2026` | Read-only telemetry and log observation |

---

## 🧪 Testing System Monitoring

1. **Verify Live Telemetry**: Log in to `http://localhost:5173`. You will see actual CPU%, RAM%, Disks, and Network metrics streaming every 5 seconds.
2. **Test Log Ingestion**:
   In PowerShell, append a line to `agent/sample-app.log`:
   ```powershell
   Add-Content -Path D:\SysPulse\agent\sample-app.log -Value "[$(Get-Date -Format o)] ERROR: Payment gateway handshake failed"
   ```
   *Within 5 seconds, the log entry will appear in the Live Log stream without reloading the page!*
3. **Test Controlled CPU Stress & Alert**:
   Navigate to **Settings** ➔ Click **CPU_TEST_START**.
   *The agent spins a controlled 15-second CPU workload, the CPU graph spikes in real-time, and after 3 consecutive spikes, an alert is triggered! Click **CPU_TEST_STOP** or wait 15s for automatic bounded termination.*
4. **Test Disconnection & Heartbeat**:
   Press `Ctrl+C` in the agent terminal.
   *After 45 seconds, the backend marks the machine as `OFFLINE`, and an offline alert appears in the dashboard.*
