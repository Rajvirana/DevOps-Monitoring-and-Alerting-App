import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));

function getByPath(obj, path) {
  return path.split(".").reduce((o, k) => (o == null ? o : o[k]), obj);
}

function compare(operator, left, threshold) {
  switch (operator) {
    case ">":
      return left > threshold;
    case ">=":
      return left >= threshold;
    case "<":
      return left < threshold;
    case "<=":
      return left <= threshold;
    case "==":
      return left === threshold;
    default:
      return false;
  }
}

export function loadAlertConfig() {
  const path = join(__dirname, "../config/alerts.json");
  const raw = readFileSync(path, "utf8");
  return JSON.parse(raw);
}

/**
 * @param {object} config
 * @param {object} snapshot - metrics snapshot
 * @param {Map<string, number>} lastFired - rule id -> timestamp
 */
export function evaluateRules(config, snapshot, lastFired) {
  const fired = [];
  const now = Date.now();
  for (const rule of config.rules ?? []) {
    const value = getByPath(snapshot, rule.metric);
    if (typeof value !== "number" || Number.isNaN(value)) continue;
    const triggered = compare(rule.operator, value, rule.threshold);
    if (!triggered) continue;
    const last = lastFired.get(rule.id) ?? 0;
    const cd = rule.cooldownMs ?? 60000;
    if (now - last < cd) continue;
    lastFired.set(rule.id, now);
    fired.push({
      id: rule.id,
      severity: rule.severity ?? "warning",
      message: rule.message ?? rule.id,
      metric: rule.metric,
      operator: rule.operator,
      value,
      threshold: rule.threshold,
      ts: now,
    });
  }
  return fired;
}
