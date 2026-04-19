import cors from "cors";
import express from "express";
import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "socket.io";
import { evaluateRules, loadAlertConfig } from "./alerts.js";
import { collectMetrics } from "./collector.js";
import { dispatchAlertNotifications } from "./notifications.js";
import { formatPrometheusMetrics } from "./prometheus.js";

const __dirname = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 4000;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || "http://localhost:5173";
const clientDist = join(__dirname, "../../client/dist");

/** Allow Vite (5173), app (4000), localhost vs 127.0.0.1, and optional CORS_ORIGINS. Set CORS_ORIGINS=* to reflect any Origin (e.g. odd hostnames). */
const CORS_EXTRA = (process.env.CORS_ORIGINS ?? "")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);
const CORS_ALLOW_ANY = process.env.CORS_ORIGINS === "*";
const CORS_ORIGIN_LIST = [
  ...new Set([
    CLIENT_ORIGIN,
    `http://localhost:${PORT}`,
    `http://127.0.0.1:${PORT}`,
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    ...CORS_EXTRA,
  ]),
];

/** Browsers use different Origins (localhost vs 127.0.0.1, any port). Socket.IO rejects if not listed. */
function corsAllowed(origin) {
  if (CORS_ALLOW_ANY) return true;
  if (!origin) return true;
  try {
    const h = new URL(origin).hostname;
    if (h === "localhost" || h === "127.0.0.1" || h === "[::1]") return true;
  } catch {
    /* ignore */
  }
  return CORS_ORIGIN_LIST.includes(origin);
}

const app = express();
app.use(
  cors({
    credentials: false,
    origin(origin, callback) {
      callback(null, corsAllowed(origin));
    },
  }),
);
app.use(express.json());

let latestSnapshot = null;
let alertsFiredTotal = 0;
const alertHistory = [];
const MAX_ALERT_HISTORY = 200;
const lastFired = new Map();

function pushAlerts(alerts) {
  for (const a of alerts) {
    alertHistory.unshift(a);
    if (alertHistory.length > MAX_ALERT_HISTORY) alertHistory.pop();
  }
}

app.get("/api/health", (_req, res) => {
  res.json({ ok: true, service: "devops-monitor" });
});

app.get("/api/metrics/latest", (_req, res) => {
  res.json(latestSnapshot ?? { error: "no data yet" });
});

app.get("/api/alerts/history", (_req, res) => {
  res.json(alertHistory);
});

app.get("/api/config/alerts", (_req, res) => {
  try {
    res.json(loadAlertConfig());
  } catch (e) {
    res.status(500).json({ error: String(e.message) });
  }
});

app.get("/metrics", (_req, res) => {
  res.type("text/plain; version=0.0.4; charset=utf-8");
  res.send(
    formatPrometheusMetrics(latestSnapshot, { alertsFiredTotal }),
  );
});

if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get("*", (req, res, next) => {
    if (
      req.path.startsWith("/api") ||
      req.path.startsWith("/socket.io") ||
      req.path === "/metrics"
    ) {
      return next();
    }
    res.sendFile(join(clientDist, "index.html"));
  });
}

const httpServer = createServer(app);
const io = new Server(httpServer, {
  cors: {
    origin(origin, callback) {
      callback(null, corsAllowed(origin));
    },
    methods: ["GET", "POST"],
  },
});

io.on("connection", (socket) => {
  if (latestSnapshot) socket.emit("metrics", latestSnapshot);
  socket.emit("alerts:history", alertHistory.slice(0, 50));
});

async function loop() {
  let config = loadAlertConfig();
  const interval = () => config.pollIntervalMs ?? 2000;

  const tick = async () => {
    try {
      config = loadAlertConfig();
      const snapshot = await collectMetrics();
      latestSnapshot = snapshot;
      io.emit("metrics", snapshot);

      const newAlerts = evaluateRules(config, snapshot, lastFired);
      if (newAlerts.length) {
        alertsFiredTotal += newAlerts.length;
        pushAlerts(newAlerts);
        for (const a of newAlerts) {
          io.emit("alert", a);
          console.warn(
            `[ALERT ${a.severity}] ${a.message} (${a.metric}=${a.value})`,
          );
        }
        await dispatchAlertNotifications(config, {
          alerts: newAlerts,
          snapshot,
        });
      }
    } catch (err) {
      console.error("metrics tick failed:", err);
    }
  };

  await tick();
  setInterval(tick, interval());
}

httpServer.listen(PORT, "0.0.0.0", () => {
  console.log(`Monitor API + WebSocket on http://localhost:${PORT}`);
  loop();
});
