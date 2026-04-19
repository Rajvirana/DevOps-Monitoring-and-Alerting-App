import os from "node:os";
import si from "systeminformation";

function safeUptime() {
  try {
    return os.uptime();
  } catch {
    return 0;
  }
}

function demoSnapshot() {
  const t = Date.now() / 8000;
  const cpu = Math.min(95, 25 + Math.sin(t) * 35 + Math.random() * 8);
  const mem = Math.min(92, 45 + Math.cos(t * 1.1) * 25);
  const diskFree = Math.max(8, 55 + Math.sin(t * 0.7) * 12);
  return {
    ts: Date.now(),
    hostname: os.hostname?.() ?? "demo-host",
    uptime: safeUptime(),
    _demo: true,
    cpu: {
      load: { avg: Math.round(cpu * 10) / 10, cores: os.cpus()?.length ?? 4 },
      speed: 0,
    },
    memory: {
      total: 16 * 1024 ** 3,
      used: Math.floor((mem / 100) * 16 * 1024 ** 3),
      usedPercent: Math.round(mem * 10) / 10,
    },
    disk: {
      mount: "/",
      total: 512 * 1024 ** 3,
      used: Math.floor(0.5 * 512 * 1024 ** 3),
      freePercent: Math.round(diskFree * 10) / 10,
    },
    network: {
      iface: "demo0",
      rx_sec: 1024 * (2 + Math.random()),
      tx_sec: 512 * (1 + Math.random()),
    },
  };
}

/**
 * @returns {Promise<object>}
 */
async function collectLive() {
  const [osInfo, currentLoad, mem, fsSize, netStats] = await Promise.all([
    si.osInfo(),
    si.currentLoad(),
    si.mem(),
    si.fsSize(),
    si.networkStats(),
  ]);

  const mainDisk = fsSize[0] ?? {
    mount: "/",
    size: 0,
    used: 0,
    available: 0,
  };
  const total = mainDisk.size || 1;
  const free = mainDisk.available ?? Math.max(0, total - (mainDisk.used || 0));
  const freePercent = (free / total) * 100;

  const iface =
    netStats.find((n) => n.iface && !String(n.iface).includes("lo")) ??
    netStats[0] ??
    {};

  return {
    ts: Date.now(),
    hostname: osInfo.hostname,
    uptime: safeUptime(),
    cpu: {
      load: {
        avg: Math.min(
          100,
          Math.round(
            (currentLoad.currentLoad ?? currentLoad.currentload ?? 0) * 10,
          ) / 10,
        ),
        cores: currentLoad.cpus?.length ?? 0,
      },
      speed: currentLoad.avgLoad ?? 0,
    },
    memory: {
      total: mem.total,
      used: mem.used,
      usedPercent: mem.total
        ? Math.round((mem.used / mem.total) * 1000) / 10
        : 0,
    },
    disk: {
      mount: mainDisk.mount,
      total,
      used: mainDisk.used ?? 0,
      freePercent: Math.round(freePercent * 10) / 10,
    },
    network: {
      iface: iface.iface ?? "default",
      rx_sec: iface.rx_sec ?? 0,
      tx_sec: iface.tx_sec ?? 0,
    },
  };
}

/**
 * @returns {Promise<object>}
 */
export async function collectMetrics() {
  if (process.env.DEMO_METRICS === "1") {
    return demoSnapshot();
  }
  try {
    return await collectLive();
  } catch (err) {
    console.warn(
      "Live metrics unavailable, using demo stream:",
      err?.message ?? err,
    );
    return demoSnapshot();
  }
}
