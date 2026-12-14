import type { WilsonCI } from './types';

export const Z_95 = 1.959963984540054;

/** 1:1 對應 mc_circuit_yield.c 的 53 個對數間隔收斂檢查點 */
export const CONV_POINTS: readonly number[] = [
  10, 12, 15, 18, 22, 27, 33, 40, 50, 60, 75, 90,
  100, 120, 150, 180, 220, 270, 330, 400, 500, 600, 750, 900,
  1000, 1200, 1500, 1800, 2200, 2700, 3300, 4000, 5000, 6000, 7500, 9000,
  10000, 12000, 15000, 18000, 22000, 27000, 33000, 40000, 50000, 60000, 75000, 90000,
  100000, 120000, 150000, 175000, 200000,
];

/**
 * Wilson Score Interval (95% 預設)：
 * 即使 passCount === trials（100% 全數合格）亦誠實給出非零不確定下界，
 * 避免 Wald 區間在邊界塌陷為 [100%, 100%]。
 */
export function wilsonInterval(
  passCount: number,
  trials: number,
  z: number = Z_95
): WilsonCI {
  if (trials <= 0) {
    return {
      yieldPct: 0,
      lowPct: 0,
      highPct: 100,
      passCount: 0,
      failCount: 0,
      trials: 0,
    };
  }
  const k = Math.max(0, Math.min(trials, Math.round(passCount)));
  const p = k / trials;
  const z2 = z * z;
  const denom = 1.0 + z2 / trials;
  const center = (p + z2 / (2.0 * trials)) / denom;
  const half =
    (z * Math.sqrt((p * (1.0 - p)) / trials + z2 / (4.0 * trials * trials))) /
    denom;

  return {
    yieldPct: p * 100.0,
    lowPct: k === 0 ? 0.0 : Math.max(0.0, (center - half) * 100.0),
    highPct: k === trials ? 100.0 : Math.min(100.0, (center + half) * 100.0),
    passCount: k,
    failCount: trials - k,
    trials,
  };
}

/** 兩組 Wilson 95% CI 是否重疊 */
export function ciOverlaps(a: WilsonCI, b: WilsonCI): boolean {
  return a.lowPct <= b.highPct && b.lowPct <= a.highPct;
}

/** 兩階段平均數與無偏標準差 (N - 1)，對應 mc_circuit_yield.c compute_stats() */
export function computeMeanStd(
  data: Float64Array,
  n: number
): { mean: number; std: number } {
  if (n <= 0) return { mean: 0, std: 0 };
  let sum = 0.0;
  for (let i = 0; i < n; i++) {
    sum += data[i];
  }
  const mean = sum / n;
  if (n < 2) return { mean, std: 0 };
  let sqSum = 0.0;
  for (let i = 0; i < n; i++) {
    const diff = data[i] - mean;
    sqSum += diff * diff;
  }
  return { mean, std: Math.sqrt(sqSum / (n - 1)) };
}

/** 線性插值分位數，對應 mc_circuit_yield.c get_percentile() */
export function getPercentile(sorted: Float64Array, n: number, p: number): number {
  if (n <= 0) return 0;
  if (n === 1 || p <= 0) return sorted[0];
  if (p >= 1) return sorted[n - 1];
  const pos = p * (n - 1);
  const idx = Math.floor(pos);
  const frac = pos - idx;
  if (idx + 1 >= n) return sorted[n - 1];
  return sorted[idx] + frac * (sorted[idx + 1] - sorted[idx]);
}
