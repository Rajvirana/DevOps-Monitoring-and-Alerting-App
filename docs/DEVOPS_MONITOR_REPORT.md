# Real-Time DevOps Monitor — Technical Report

**Generated:** April 18, 2026

---

## 1. Purpose

This is a **real-time DevOps monitoring** application: a Node.js service samples **host metrics** (CPU, memory, disk, network), runs **configurable threshold alerts**, serves a **browser dashboard** with live charts, exposes **Prometheus** text metrics for scraping, and can notify **Slack, Discord, or a generic JSON webhook** when rules fire.

Design emphasis: the UI updates via **plain HTTP polling** (no WebSocket required in the browser), so it works behind Docker, proxies, and restrictive networks.

---

## 2. Repository layout (npm workspaces)

| Area | Role |
|------|------|
| `server/` | Express app, metric collection, alerts, `/metrics`, optional Socket.IO |
| `client/` | Vite + TypeScript single-page app, Chart.js charts |
| `prometheus/` | Scrape config for the monitor |
| `grafana/` | Datasource + dashboard provisioning for Grafana |

Root scripts: `npm run dev` runs server + Vite together; `npm run prod` builds the client and serves static files from the same Node process; `npm run docker:up` builds and starts Docker Compose.

---

## 3. End-to-end architecture

**Data flow**

1. A **background loop** runs on an interval (default **2s**, from `pollIntervalMs` in `server/config/alerts.json`).
2. Each tick calls **`collectMetrics()`** in `server/src/collector.js`, which uses **`systeminformation`** for OS load, memory, primary disk, and network stats. If `DEMO_METRICS=1` or live collection fails, it falls back to a **synthetic demo** snapshot.
3. The latest result is stored in **`latestSnapshot`** and exposed as JSON at **`GET /api/metrics/latest`**.
4. **`evaluateRules()`** in `server/src/alerts.js` compares each rule’s `metric` path (dot notation, e.g. `cpu.load.avg`) to a threshold with an operator; **cooldown** per rule id avoids alert spam.
5. New alerts are appended to **`alertHistory`**, emitted on Socket.IO as **`alert`**, logged to the console, and passed to **`dispatchAlertNotifications()`** for webhooks.
6. **`formatPrometheusMetrics()`** in `server/src/prometheus.js` turns the same snapshot into **Prometheus exposition format** at **`GET /metrics`** (gauges + `devops_alerts_fired_total` counter).

---

## 4. Server (`server/src/index.js`)

**HTTP**

- **`GET /api/health`** — liveness JSON.
- **`GET /api/metrics/latest`** — last snapshot (or `{ error: "no data yet" }` before first tick).
- **`GET /api/alerts/history`** — recent alert events (capped at 200 server-side).
- **`GET /api/config/alerts`** — reads `alerts.json` (for inspection).
- **`GET /metrics`** — Prometheus text.

**Static UI**

- If `client/dist` exists, Express serves it and **`GET *`** returns `index.html` for SPA routes, except `/api`, `/socket.io`, and `/metrics`.

**CORS**

- Configurable via `CLIENT_ORIGIN`, optional comma-separated `CORS_ORIGINS`, or **`CORS_ORIGINS=*`** for permissive origins (useful in Compose).

**Socket.IO**

- On connect, clients receive the current snapshot and recent alerts. The server also **`emit("metrics", snapshot)`** on each tick and **`emit("alert", …)`** per new alert. The **bundled browser UI does not use Socket.IO**; it only polls REST. Socket.IO is there for **optional programmatic clients**.

---

## 5. Metric collection (`server/src/collector.js`)

- **Live path:** parallel `systeminformation` calls: `osInfo`, `currentLoad`, `mem`, `fsSize` (first mount as “primary” disk), `networkStats` (prefers a non-loopback interface).
- **Output shape:** timestamp, hostname, uptime, nested `cpu`, `memory`, `disk`, `network` — this matches what the UI and Prometheus formatter expect.
- **Demo / fallback:** `DEMO_METRICS=1` or catch from failed live collection → animated fake metrics with `_demo: true`.

---

## 6. Alerts (`server/src/alerts.js` + `server/config/alerts.json`)

- Rules are **JSON**: `id`, `metric` (path into the snapshot), `operator` (`>`, `>=`, `<`, `<=`, `==`), `threshold`, optional `severity`, `message`, `cooldownMs`.
- **`lastFired` map** stores last fire time per rule id; repeats inside the cooldown window are ignored.
- Default rules watch high CPU, high memory, and low disk free space.

---

## 7. Notifications (`server/src/notifications.js`)

- **Environment overrides file:** `ALERT_WEBHOOK_URL`, `SLACK_WEBHOOK_URL`, `DISCORD_WEBHOOK_URL` take precedence over URLs in `alerts.json`.
- Payload: `{ alerts: [...], snapshot: {...} }` for generic webhooks; Slack/Discord get formatted messages/embeds.
- All sends are **best-effort** (`Promise.allSettled`, errors swallowed).

---

## 8. Client (`client/src/main.ts`)

- **Vite** builds a single-page app; **Chart.js** draws two line charts (CPU %; memory % and disk free % on one chart) with a rolling window (**60 points**).
- **Polling:** `GET /api/metrics/latest` every **2s**; `GET /api/alerts/history` every **3s** (with deduplication keys so new rows only append when needed).
- KPI cards show CPU, memory, disk free, network throughput; footer shows hostname and uptime.
- **No WebSocket client** — aligns with “works everywhere” networking.

---

## 9. Docker

**Image (`Dockerfile`)**

- **Stage 1:** `npm ci`, build client with `npm run build -w client`.
- **Stage 2:** production `npm ci --omit=dev`, copy `server` and built `client/dist`, run `node server/src/index.js`, expose **4000**, **healthcheck** on `/api/health`.

**Compose (`docker-compose.yml`)**

- **`monitor`:** built from Dockerfile, port **`${MONITOR_PORT:-4001}:4000`**, mounts `./server/config` read-only so you can edit **`alerts.json`** without rebuild.
- **`prometheus`:** scrapes **`monitor:4000/metrics`** on the Docker network (`prometheus/prometheus.yml`).
- **`grafana`:** Prometheus datasource + provisioned **DevOps Host Monitor** dashboard; persistent volume for Grafana data.

---

## 10. Observability chain

1. Monitor exposes **`/metrics`** in Prometheus text format.
2. **Prometheus** scrapes every **10s** (per `prometheus.yml`).
3. **Grafana** proxies queries to **`http://prometheus:9090`** and displays the bundled dashboard (CPU, memory, disk, network, alerts counter, uptime, etc.).

---

## 11. Configuration summary

| Variable / file | Effect |
|-----------------|--------|
| `PORT` | HTTP port (default 4000) |
| `CLIENT_ORIGIN` | CORS / Socket.IO origin for dev |
| `CORS_ORIGINS` | Extra origins or `*` |
| `DEMO_METRICS=1` | Force demo metrics |
| `ALERT_WEBHOOK_URL` / `SLACK_WEBHOOK_URL` / `DISCORD_WEBHOOK_URL` | Notifications |
| `MONITOR_PORT` (Compose) | Host port for the monitor (default 4001) |
| `server/config/alerts.json` | Poll interval, rules, optional webhook URLs in JSON |

---

## 12. Mental model

**One Node process** runs a timer that **samples the machine**, **evaluates JSON rules**, **serves REST + static UI**, **optionally pushes over Socket.IO**, and **exposes Prometheus metrics**. **Prometheus + Grafana** sit beside it in Compose for long-term graphs and ops dashboards; they are **consumers** of `/metrics`, not drivers of the app logic.
