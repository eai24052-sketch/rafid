export type Reading = { at: number; level: number; flow: number; salinity: number };

/** Holt's linear method: a smoothed level plus a smoothed slope */
export function forecast(values: number[], steps: number, alpha = 0.5, beta = 0.2) {
  if (values.length < 2) return Array.from({ length: steps }, () => values[0] ?? 0);
  let level = values[0]!, slope = values[1]! - values[0]!;
  for (const value of values.slice(1)) {
    const before = level;
    level = alpha * value + (1 - alpha) * (level + slope);
    slope = beta * (level - before) + (1 - beta) * slope;
  }
  return Array.from({ length: steps }, (_, i) => level + slope * (i + 1));
}

/** Positions that sit far from the readings just before them */
export function anomalies(values: number[], window = 12, limit = 4) {
  const found: number[] = [];
  for (let i = window; i < values.length; i++) {
    const past = values.slice(i - window, i);
    const mean = past.reduce((a, b) => a + b, 0) / window;
    const spread = Math.sqrt(past.reduce((a, b) => a + (b - mean) ** 2, 0) / window);
    if (Math.abs(values[i]! - mean) > Math.max(spread, 0.03) * limit) found.push(i);
  }
  return found;
}

export type State = 'normal' | 'low' | 'high' | 'rising';
export function state(levels: number[], low: number, high: number): State {
  const now = levels.at(-1) ?? 0;
  if (now >= high) return 'high';
  if (now <= low) return 'low';
  return Math.max(...forecast(levels.slice(-24), 12)) >= high ? 'rising' : 'normal';
}
