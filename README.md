# Real-Time DevOps Monitoring

Node.js service that samples host metrics (CPU, memory, disk, network), evaluates alert rules, and ships a web dashboard with live charts. The **browser UI** refreshes over **plain HTTP** (no WebSocket required), so it works behind Docker, proxies, and strict networks.

## Quick start

```bash
npm install
npm run dev
```

- API: [http://localhost:4000](http://localhost:4000)
- Dashboard (Vite dev server): [http://localhost:5173](http://localhost:5173)

Production-style run (dashboard built and served by the same process):

```bash
npm run prod
```

Open [http://localhost:4000](http://localhost:4000) for the UI and API.

## Docker Compose (monitor + Prometheus + Grafana)

Build and run the stack (monitor scrapable at `/metrics`, Prometheus UI, Grafana with Prometheus datasource):

```bash
cp .env.example .env
# optional: add SLACK_WEBHOOK_URL / DISCORD_WEBHOOK_URL / ALERT_WEBHOOK_URL
npm run docker:up
```

| Service | URL | Notes |
|---------|-----|--------|
| Monitor (UI + API) | [http://localhost:4001](http://localhost:4001) | Compose default host port is **4001** (see `MONITOR_PORT`) so **4000** stays free for `npm run prod` |
| Prometheus | [http://localhost:9090](http://localhost:9090) | Targets → `devops-monitor` |
| Grafana | [http://localhost:3000](http://localhost:3000) | Login `admin` / `admin` (change in production) |

After Grafana loads, open **Dashboards → DevOps → DevOps Host Monitor** (provisioned automatically: CPU, memory, disk, network, alert counter, uptime; refresh **5s**).

`./server/config` is mounted read-only into the container so you can tune `alerts.json` without rebuilding.

Compose sets **`CORS_ORIGINS=*`** on the monitor service by default (harmless for the HTTP-based dashboard).

### Port already in use

Compose defaults to **`MONITOR_PORT=4001`** so it does not bind **4000**. If **4001** (or your chosen port) is taken, set another in `.env`:

```bash
echo "MONITOR_PORT=4002" >> .env
docker compose up --build -d
```

### If Prometheus or Grafana misbehave

1. **Recreate the stack** (picks up provisioning + image fixes):  
   `docker compose down && docker compose up --build -d`
2. **Reset Grafana’s database** (fixes broken datasource/dashboard state from an old run):  
   `docker compose down && docker volume rm devopsgrpproject_grafana-data 2>/dev/null; docker compose up --build -d`  
   (Volume name may match your project folder; run `docker volume ls | grep grafana` if unsure.)
3. **Grafana provisioning** uses the standard paths `grafana/provisioning/datasources/` and `grafana/provisioning/dashboards/` (Grafana only reads those directory names, not numbered prefixes).
4. **Prometheus target** must show **UP** for `monitor:4000` — the app listens on **`0.0.0.0`** inside the container so scrapes from the Docker network work.

### One-shot checks (local)

```bash
npm run verify          # builds the web client
npm run docker:up       # rebuild images and start the stack
```

## Prometheus metrics

The monitor exposes **Prometheus text format** at:

- **GET** `/metrics` on the monitor (Compose: [http://localhost:4001/metrics](http://localhost:4001/metrics); local `npm run prod`: [http://localhost:4000/metrics](http://localhost:4000/metrics))

Included series (gauges unless noted): `host_cpu_load_percent`, `host_memory_used_percent`, `host_disk_free_percent`, `host_network_rx_bytes_per_second`, `host_network_tx_bytes_per_second`, `host_uptime_seconds`, and counter `devops_alerts_fired_total`. Labels include `hostname` and `demo` when using synthetic metrics.

## Notifications (generic, Slack, Discord)

On each alert firing, the server can notify one or more channels:

| Channel | Config | Env override |
|---------|--------|----------------|
| Generic JSON webhook | `webhookUrl` in `server/config/alerts.json` | `ALERT_WEBHOOK_URL` |
| Slack Incoming Webhook | `slackWebhookUrl` | `SLACK_WEBHOOK_URL` |
| Discord webhook | `discordWebhookUrl` | `DISCORD_WEBHOOK_URL` |

Env vars win over the JSON file when set. Payload shape for the generic webhook: `{ "alerts": [...], "snapshot": { ... } }`.

Example message bodies (for reference or custom integrations) live under [`templates/`](templates/):

- [`templates/slack-incoming-webhook.example.json`](templates/slack-incoming-webhook.example.json)
- [`templates/discord-webhook.example.json`](templates/discord-webhook.example.json)

## Configuration

- **Alert rules**: edit `server/config/alerts.json` (thresholds, operators `>`, `>=`, `<`, `<=`, `==`, cooldowns, optional webhook URLs).
- **Environment variables**:
  - `PORT` — HTTP port (default `4000`).
  - `CLIENT_ORIGIN` — CORS origin for the Vite dev server (default `http://localhost:5173`).
  - `ALERT_WEBHOOK_URL` — optional JSON POST for fired alerts (overrides `webhookUrl` in config).
  - `SLACK_WEBHOOK_URL` — Slack Incoming Webhook URL (overrides `slackWebhookUrl`).
  - `DISCORD_WEBHOOK_URL` — Discord webhook URL (overrides `discordWebhookUrl`).
  - `DEMO_METRICS=1` — force synthetic metrics (for demos or environments without host access).
  - `CORS_ORIGINS=*` — allow any browser `Origin` for REST APIs (and optional Socket.IO clients). You can also add comma-separated origins (e.g. `http://myhost:4000`).

## API

| Method | Path | Description |
|--------|------|-------------|
| GET | `/api/health` | Service health |
| GET | `/api/metrics/latest` | Last metrics snapshot (JSON) |
| GET | `/metrics` | Prometheus exposition format |
| GET | `/api/alerts/history` | Recent alert events |
| GET | `/api/config/alerts` | Current alert configuration |

The web UI polls **`GET /api/metrics/latest`** and **`GET /api/alerts/history`**. The server also exposes **Socket.IO** for optional programmatic clients (`metrics`, `alert`, `alerts:history`).

## Project layout

- `server/` — Express, optional Socket.IO, `systeminformation` collector, alert engine, Prometheus text, Slack/Discord helpers.
- `client/` — Vite + TypeScript dashboard (Chart.js).
- `prometheus/` — Prometheus scrape config for Compose.
- `grafana/provisioning/datasources/` — Prometheus datasource.
- `grafana/provisioning/dashboards/` — Dashboard file provider.
- `grafana/dashboards/` — Prebuilt **DevOps Host Monitor** Grafana dashboard (JSON).
- `templates/` — Example Slack/Discord JSON payloads.
