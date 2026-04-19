export type MetricsSnapshot = {
  ts: number;
  hostname: string;
  uptime: number;
  /** Present when the server could not read the host and is using synthetic data */
  _demo?: boolean;
  cpu: {
    load: { avg: number; cores: number };
    speed: number;
  };
  memory: {
    total: number;
    used: number;
    usedPercent: number;
  };
  disk: {
    mount: string;
    total: number;
    used: number;
    freePercent: number;
  };
  network: {
    iface: string;
    rx_sec: number;
    tx_sec: number;
  };
};

export type AlertEvent = {
  id: string;
  severity: string;
  message: string;
  metric: string;
  operator: string;
  value: number;
  threshold: number;
  ts: number;
};
