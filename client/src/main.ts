import "./styles.css";
import {
  Chart,
  type ChartConfiguration,
  registerables,
} from "chart.js";
import type { AlertEvent, MetricsSnapshot } from "./types";

Chart.register(...registerables);

const MAX_POINTS = 60;
const METRICS_POLL_MS = 2000;
const ALERTS_POLL_MS = 3000;

const seenAlertKeys = new Set<string>();
let alertsHydrated = false;
let metricsPollErrors = 0;

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  const u = ["KB", "MB", "GB", "TB"];
  let v = n;
  let i = -1;
  do {
    v /= 1024;
    i++;
  } while (v >= 1024 && i < u.length - 1);
  return `${v.toFixed(1)} ${u[i]}`;
}

function formatUptime(sec: number): string {
  const d = Math.floor(sec / 86400);
  const h = Math.floor((sec % 86400) / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = Math.floor(sec % 60);
  const parts: string[] = [];
  if (d) parts.push(`${d}d`);
  if (h || d) parts.push(`${h}h`);
  parts.push(`${m}m`);
  parts.push(`${s}s`);
  return parts.join(" ");
}

const app = document.querySelector<HTMLDivElement>("#app")!;

app.innerHTML = `
  <div class="layout">
    <header class="header">
      <div>
        <h1>Real-Time DevOps Monitor</h1>
        <p class="subtitle">Live system metrics · configurable alerts · HTTP refresh (works everywhere)</p>
      </div>
      <div class="header-right">
        <div class="status-pill" id="demo-pill" hidden>
          <span class="demo-tag">Demo metrics</span>
        </div>
        <div class="status-pill ok" id="conn-status">
          <span class="dot"></span>
          <span id="conn-label">Starting…</span>
        </div>
      </div>
    </header>

    <section class="kpis" id="kpis"></section>

    <section class="charts">
      <div class="card chart-wrap">
        <h2>CPU load (%)</h2>
        <canvas id="chart-cpu"></canvas>
      </div>
      <div class="card chart-wrap">
        <h2>Memory &amp; disk</h2>
        <canvas id="chart-mem"></canvas>
      </div>
    </section>

    <section class="card alerts">
      <div class="alerts-head">
        <h2>Alert stream</h2>
        <button type="button" class="btn-ghost" id="clear-alerts">Clear view</button>
      </div>
      <ul class="alert-list" id="alert-list"></ul>
    </section>

    <footer class="footer">
      <span id="host-meta">—</span>
    </footer>
  </div>
`;

const labels: string[] = [];
const cpuData: number[] = [];
const memData: number[] = [];
const diskFreeData: number[] = [];

function pushSeries(ts: number, cpu: number, mem: number, diskFree: number) {
  const t = new Date(ts).toLocaleTimeString();
  labels.push(t);
  cpuData.push(cpu);
  memData.push(mem);
  diskFreeData.push(diskFree);
  while (labels.length > MAX_POINTS) {
    labels.shift();
    cpuData.shift();
    memData.shift();
    diskFreeData.shift();
  }
}

const cpuCtx = document.getElementById("chart-cpu") as HTMLCanvasElement;
const memCtx = document.getElementById("chart-mem") as HTMLCanvasElement;

const cpuConfig: ChartConfiguration = {
  type: "line",
  data: {
    labels,
    datasets: [
      {
        label: "CPU %",
        data: cpuData,
        borderColor: "#38bdf8",
        backgroundColor: "rgba(56, 189, 248, 0.15)",
        fill: true,
        tension: 0.35,
        pointRadius: 0,
      },
    ],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    scales: {
      x: { ticks: { maxTicksLimit: 8, color: "#94a3b8" }, grid: { color: "#1e293b" } },
      y: {
        min: 0,
        max: 100,
        ticks: { color: "#94a3b8" },
        grid: { color: "#1e293b" },
      },
    },
    plugins: { legend: { labels: { color: "#e2e8f0" } } },
  },
};

const memConfig: ChartConfiguration = {
  type: "line",
  data: {
    labels,
    datasets: [
      {
        label: "Memory %",
        data: memData,
        borderColor: "#a78bfa",
        backgroundColor: "rgba(167, 139, 250, 0.12)",
        fill: true,
        tension: 0.35,
        pointRadius: 0,
      },
      {
        label: "Disk free %",
        data: diskFreeData,
        borderColor: "#34d399",
        backgroundColor: "rgba(52, 211, 153, 0.08)",
        fill: true,
        tension: 0.35,
        pointRadius: 0,
      },
    ],
  },
  options: {
    responsive: true,
    maintainAspectRatio: false,
    animation: false,
    scales: {
      x: { ticks: { maxTicksLimit: 8, color: "#94a3b8" }, grid: { color: "#1e293b" } },
      y: {
        min: 0,
        max: 100,
        ticks: { color: "#94a3b8" },
        grid: { color: "#1e293b" },
      },
    },
    plugins: { legend: { labels: { color: "#e2e8f0" } } },
  },
};

const chartCpu = new Chart(cpuCtx, cpuConfig);
const chartMem = new Chart(memCtx, memConfig);

function renderKpis(m: MetricsSnapshot) {
  const el = document.getElementById("kpis")!;
  el.innerHTML = `
    <div class="kpi">
      <span class="kpi-label">CPU</span>
      <span class="kpi-value">${m.cpu.load.avg.toFixed(1)}%</span>
      <span class="kpi-hint">${m.cpu.load.cores} cores</span>
    </div>
    <div class="kpi">
      <span class="kpi-label">Memory</span>
      <span class="kpi-value">${m.memory.usedPercent.toFixed(1)}%</span>
      <span class="kpi-hint">${formatBytes(m.memory.used)} / ${formatBytes(m.memory.total)}</span>
    </div>
    <div class="kpi">
      <span class="kpi-label">Disk free</span>
      <span class="kpi-value">${m.disk.freePercent.toFixed(1)}%</span>
      <span class="kpi-hint">${m.disk.mount}</span>
    </div>
    <div class="kpi">
      <span class="kpi-label">Network</span>
      <span class="kpi-value">↓ ${formatBytes(m.network.rx_sec)}/s</span>
      <span class="kpi-hint">↑ ${formatBytes(m.network.tx_sec)}/s · ${m.network.iface}</span>
    </div>
  `;
  document.getElementById("host-meta")!.textContent =
    `${m.hostname} · uptime ${formatUptime(m.uptime)} · last update ${new Date(m.ts).toLocaleTimeString()}`;
}

function addAlertRow(a: AlertEvent) {
  const list = document.getElementById("alert-list")!;
  const li = document.createElement("li");
  li.className = `alert-item sev-${a.severity}`;
  li.innerHTML = `
    <span class="alert-time">${new Date(a.ts).toLocaleTimeString()}</span>
    <span class="alert-sev">${a.severity}</span>
    <span class="alert-msg">${escapeHtml(a.message)}</span>
    <span class="alert-detail">${a.metric} = ${a.value} (${a.operator} ${a.threshold})</span>
  `;
  list.prepend(li);
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function applyMetrics(m: MetricsSnapshot) {
  const demoPill = document.getElementById("demo-pill")!;
  demoPill.hidden = !m._demo;
  renderKpis(m);
  pushSeries(m.ts, m.cpu.load.avg, m.memory.usedPercent, m.disk.freePercent);
  chartCpu.data.labels = labels;
  chartCpu.data.datasets[0].data = cpuData;
  chartCpu.update("none");
  chartMem.data.labels = labels;
  chartMem.data.datasets[0].data = memData;
  chartMem.data.datasets[1].data = diskFreeData;
  chartMem.update("none");
}

function setStatus(ok: boolean, detail: string) {
  const pill = document.getElementById("conn-status")!;
  const label = document.getElementById("conn-label")!;
  pill.classList.toggle("ok", ok);
  label.textContent = detail;
}

async function fetchMetricsOnce(): Promise<boolean> {
  try {
    const r = await fetch("/api/metrics/latest", { cache: "no-store" });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const m = (await r.json()) as MetricsSnapshot & { error?: string };
    if (m && typeof m.ts === "number") {
      applyMetrics(m);
      metricsPollErrors = 0;
      setStatus(true, `Live · refresh every ${METRICS_POLL_MS / 1000}s`);
      return true;
    }
    setStatus(false, "No metrics yet (waiting for server)");
    return false;
  } catch (e) {
    metricsPollErrors += 1;
    const msg = e instanceof Error ? e.message : "request failed";
    setStatus(
      false,
      metricsPollErrors > 3
        ? `Cannot reach API (${msg}) — check URL/port`
        : `Retrying… (${msg})`,
    );
    return false;
  }
}

async function fetchAlertsOnce(): Promise<void> {
  try {
    const r = await fetch("/api/alerts/history", { cache: "no-store" });
    if (!r.ok) return;
    const hist = (await r.json()) as AlertEvent[];
    if (!alertsHydrated) {
      const list = document.getElementById("alert-list")!;
      list.innerHTML = "";
      const slice = hist.slice(0, 50);
      for (const a of slice) {
        seenAlertKeys.add(`${a.id}-${a.ts}`);
        addAlertRow(a);
      }
      alertsHydrated = true;
      return;
    }
    for (const a of hist) {
      const key = `${a.id}-${a.ts}`;
      if (seenAlertKeys.has(key)) break;
      seenAlertKeys.add(key);
      addAlertRow(a);
    }
  } catch {
    /* ignore */
  }
}

document.getElementById("clear-alerts")!.addEventListener("click", () => {
  document.getElementById("alert-list")!.innerHTML = "";
  seenAlertKeys.clear();
  alertsHydrated = false;
  void fetchAlertsOnce();
});

void fetchMetricsOnce();
void fetchAlertsOnce();
setInterval(() => void fetchMetricsOnce(), METRICS_POLL_MS);
setInterval(() => void fetchAlertsOnce(), ALERTS_POLL_MS);
