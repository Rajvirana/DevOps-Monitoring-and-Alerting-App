/**
 * Prometheus text exposition format from the latest metrics snapshot.
 * @param {object | null} snapshot
 * @param {{ alertsFiredTotal?: number }} [counters]
 * @returns {string}
 */
export function formatPrometheusMetrics(snapshot, counters = {}) {
  const lines = [];
  const help = (name, text) => {
    lines.push(`# HELP ${name} ${text}`);
    lines.push(`# TYPE ${name} gauge`);
  };

  help(
    "devops_monitor_info",
    "1 if a snapshot is available, else 0",
  );
  lines.push(
    `devops_monitor_info ${snapshot ? 1 : 0}`,
  );

  const alertsTotal = counters.alertsFiredTotal ?? 0;
  lines.push(`# HELP devops_alerts_fired_total Total alert events recorded since process start`);
  lines.push(`# TYPE devops_alerts_fired_total counter`);
  lines.push(`devops_alerts_fired_total ${alertsTotal}`);

  if (!snapshot || typeof snapshot !== "object") {
    return lines.join("\n") + "\n";
  }

  const host = escapeLabel(snapshot.hostname ?? "unknown");
  const demo = snapshot._demo ? "true" : "false";

  help("host_cpu_load_percent", "Current CPU load percentage");
  lines.push(
    `host_cpu_load_percent{hostname="${host}",demo="${demo}"} ${num(snapshot.cpu?.load?.avg)}`,
  );

  help("host_cpu_cores", "Number of logical CPUs reported");
  lines.push(
    `host_cpu_cores{hostname="${host}",demo="${demo}"} ${num(snapshot.cpu?.load?.cores)}`,
  );

  help("host_memory_used_percent", "Memory used percentage");
  lines.push(
    `host_memory_used_percent{hostname="${host}",demo="${demo}"} ${num(snapshot.memory?.usedPercent)}`,
  );

  help("host_memory_used_bytes", "Memory used in bytes");
  lines.push(
    `host_memory_used_bytes{hostname="${host}",demo="${demo}"} ${num(snapshot.memory?.used)}`,
  );

  help("host_memory_total_bytes", "Total memory in bytes");
  lines.push(
    `host_memory_total_bytes{hostname="${host}",demo="${demo}"} ${num(snapshot.memory?.total)}`,
  );

  help("host_disk_free_percent", "Free disk space percentage on primary volume");
  lines.push(
    `host_disk_free_percent{hostname="${host}",demo="${demo}"} ${num(snapshot.disk?.freePercent)}`,
  );

  help("host_disk_used_bytes", "Disk used bytes on primary volume");
  lines.push(
    `host_disk_used_bytes{hostname="${host}",demo="${demo}"} ${num(snapshot.disk?.used)}`,
  );

  help("host_network_rx_bytes_per_second", "Network receive throughput bytes/sec");
  lines.push(
    `host_network_rx_bytes_per_second{hostname="${host}",iface="${escapeLabel(snapshot.network?.iface ?? "unknown")}",demo="${demo}"} ${num(snapshot.network?.rx_sec)}`,
  );

  help("host_network_tx_bytes_per_second", "Network transmit throughput bytes/sec");
  lines.push(
    `host_network_tx_bytes_per_second{hostname="${host}",iface="${escapeLabel(snapshot.network?.iface ?? "unknown")}",demo="${demo}"} ${num(snapshot.network?.tx_sec)}`,
  );

  help("host_uptime_seconds", "Host uptime in seconds");
  lines.push(
    `host_uptime_seconds{hostname="${host}",demo="${demo}"} ${num(snapshot.uptime)}`,
  );

  return lines.join("\n") + "\n";
}

function escapeLabel(s) {
  return String(s)
    .replace(/\\/g, "\\\\")
    .replace(/\n/g, "\\n")
    .replace(/"/g, '\\"');
}

function num(v) {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}
