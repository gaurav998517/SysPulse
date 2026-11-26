# SysPulse System Architecture Document
**5th-Semester B.Tech Computer Science Engineering Project**

---

## 1. Executive Summary

SysPulse is a locally deployed, centralized system health monitoring and log management platform designed for enterprise-grade Windows observability. It bridges key computer science domains:
- **Operating Systems**: Hardware counters, process states, thread workloads, Windows Event Log subsystem, and incremental file I/O offset tracking.
- **Computer Networks**: Network throughput rate computation (delta over time), socket connection lifecycle, TCP round-trip latency, and WebSocket (Socket.io) real-time streaming.
- **Database Management Systems**: MongoDB schema design, compound indexing, 7-day automated Time-To-Live (TTL) historical pruning, and deduplication hashing.
- **Web Development & Security**: Modern reactive single-page architecture (React 18 + Tailwind CSS + Recharts), JWT stateless authentication, salted bcrypt hashing, and allowlisted command dispatch without arbitrary shell exposure.

---

## 2. High-Level System Architecture Diagram

```
+-----------------------------------------------------------------------------------+
|                            MONITORED WINDOWS NODE                                 |
|                                                                                   |
|   +-------------------+   +--------------------+   +--------------------------+   |
|   | CPU / RAM / Disk  |   | sample-app.log     |   | Windows Event Logs       |   |
|   | (systeminfo / os) |   | (Byte offset tail) |   | (Get-WinEvent / Suppress)|   |
|   +---------+---------+   +---------+----------+   +------------+-------------+   |
|             |                       |                           |                 |
|             +-----------------------v---------------------------+                 |
|                                     |                                             |
|                      +--------------v--------------+                              |
|                      |   SysPulse Node.js Agent    |                              |
|                      |  - 5s Metrics Collector     |                              |
|                      |  - 15s Heartbeat Loop       |                              |
|                      |  - 3s Command Poller        |                              |
|                      |  - Bounded 500-Item Queue   |                              |
|                      |  - Exponential Retry Engine |                              |
|                      +--------------+--------------+                              |
+-------------------------------------|---------------------------------------------+
                                      | HTTP POST (x-agent-key)
                                      v
+-----------------------------------------------------------------------------------+
|                             EXPRESS.JS BACKEND                                    |
|                                                                                   |
|   +-------------------+    +--------------------+    +------------------------+   |
|   | validateAgent /   |    | Ingestion Services |    | Alert Engine           |   |
|   | JWT Auth Guard    |--->| - Metrics Service  |--->| - 3x CPU Spike Rule    |   |
|   +-------------------+    | - Log Service      |    | - RAM / Disk Threshold |   |
|                            | - Command Service  |    +-----------+------------+   |
|                            +---------+----------+                |                |
|                                      |                           v                |
|                   +------------------+---------------+   +-------+------------+   |
|                   |                                  |   | Socket.io Server   |   |
|                   v                                  v   | - new-metrics      |   |
|      +-------------------------+                     |   | - new-log          |   |
|      |      MongoDB Atlas      |                     |   | - new-alert        |   |
|      | - Users (admin/viewer)  |                     |   | - machine-status   |   |
|      | - Machines              |                     |   +-------+------------+   |
|      | - Metrics (7-day TTL)   |                             |   |                |
|      | - Logs (7-day TTL)      |                             |   |                |
|      | - Alerts (No TTL purge) |                             |   |                |
|      | - Commands Queue        |                             |   |                |
|      +-------------------------+                             |   |                |
+--------------------------------------------------------------|---|----------------+
                                                               |   |
                                        REST APIs (JWT)        |   | WebSocket
                                                               v   v
+-----------------------------------------------------------------------------------+
|                        REACT 18 VITE DASHBOARD (SPA)                              |
|                                                                                   |
|   - Real-time Sliding Window (20 Metric Points)                                   |
|   - Live Log Stream Terminal (100 Entries Max, Pause/Resume)                      |
|   - Dual Recharts CPU & RAM Telemetry (10m, 1h, 24h, 7d Filters)                  |
|   - Multi-Drive Storage Analyzer (C:, D:)                                         |
|   - Incident Lifecycle Management (Acknowledge / Resolve)                         |
|   - Safe Allowlisted Diagnostic Commands Dispatcher                               |
|   - Role-Based Access Control (Admin vs. Viewer)                                  |
+-----------------------------------------------------------------------------------+
```

---

## 3. Data Flow & Subsystem Specifications

### 3.1 Monitoring Agent Architecture
1. **CPU & Memory**: Uses `systeminformation.currentLoad()` and `os.cpus()` / `os.totalmem()` / `os.freemem()` with fallbacks.
2. **Multi-Drive Scanning**: Queries all physical drive letters (`C:`, `D:`) utilizing `systeminformation.fsSize()` backed by native `fs.statfsSync()`.
3. **Application Log Tailer**: Tracks byte offsets using `fs.openSync` and `fs.readSync`. Handles truncation, log rotation, and buffers incomplete lines.
4. **PowerShell Windows Event Log Integration**: Dispatches controlled `Get-WinEvent` commands bounded by execution timeouts and JSON formatting. Catches access permissions gracefully without stalling the agent.
5. **Resilience & Backoff**: Maintains an in-memory ring buffer (up to 500 items). Upon backend connectivity failure, transitions to exponential backoff (`delay = min(delay * 2, 30000)`).

### 3.2 Backend & Alert Rules Engine
1. **CPU Alert Rule**: Generates `CPU_CRITICAL` only after **three consecutive readings** exceed 90%. Resolves automatically when utilization normalizes.
2. **RAM & Disk Rules**: Generates warnings at 80% / 85% and critical alerts at 90% / 95%.
3. **Offline Detection**: Evaluates last heartbeat timestamp every 10 seconds. Flags node `OFFLINE` if no heartbeat is received for >45 seconds.
4. **Log Deduplication**: Produces SHA-256 fingerprint from `machineId|source|eventId|timestamp|message` to reject re-transmitted duplicates.

### 3.3 Safe Command Allowlisting
To adhere to strict security best practices, the backend and agent reject any arbitrary command execution. Only five predefined actions are recognized:
1. `HEALTH_REPORT`
2. `AGENT_STATUS`
3. `CPU_TEST_START` (Controlled 15s bounded CPU spin with timeout and cleanup)
4. `CPU_TEST_STOP`
5. `LOG_DIAGNOSTICS`
