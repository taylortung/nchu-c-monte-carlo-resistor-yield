import { solveCircuitAmps, solveNominal } from './kvl';
import { MsvcrtRng } from './rng';
import { CONV_POINTS, computeMeanStd, getPercentile, wilsonInterval } from './stats';
import type {
  CircuitParams,
  ConvergencePoint,
  DistributionMode,
  HistogramBin,
  LiveTrialSnapshot,
  ScatterSample,
  SimulationSummary,
  Vec5,
} from './types';

export const HIST_BINS = 120;
export const HIST_HALF_SPAN = 0.23;
export const SCATTER_MAX_PTS = 3000;

export interface SingleSimOptions {
  circuit: CircuitParams;
  tolPct: Vec5;
  distribution: DistributionMode;
  truncate: boolean;
  trials: number;
  seed: number;
  /** 若提供（例如 Stage 2 基準對齊），直接以該 uint32 作為起始 LCG 狀態 */
  initialRngState?: number;
}

/**
 * 單組蒙地卡羅步進器：
 * 瞬間完成模式與動畫串流模式共用完全相同的 step() 邏輯與單一 RNG 實例，
 * 從架構上保證「分批不變性（Batch-Invariance Law）」。
 */
export class MonteCarloStepper {
  private readonly cfg: SingleSimOptions;
  private readonly rng: MsvcrtRng;
  private readonly samples: Float64Array;
  private readonly histCounts: Uint32Array;
  private readonly scatter: ScatterSample[] = [];
  private readonly convergence: ConvergencePoint[] = [];

  private readonly specLowmA: number;
  private readonly specHighmA: number;
  private readonly isValidSpec: boolean;
  readonly histMin: number;
  readonly histMax: number;
  private readonly binWidth: number;

  private completed = 0;
  private passCount = 0;
  private convIdx = 0;
  private nonPositiveClampCount = 0;
  private lastTrial: LiveTrialSnapshot | null = null;
  private readonly startPerf: number;

  constructor(cfg: SingleSimOptions) {
    this.cfg = cfg;
    this.rng = new MsvcrtRng(cfg.seed);
    if (cfg.initialRngState !== undefined) {
      this.rng.setState(cfg.initialRngState);
    }

    const nom = solveNominal(cfg.circuit);
    this.specLowmA = nom.specLowmA;
    this.specHighmA = nom.specHighmA;
    this.isValidSpec = nom.isValidSpec && !nom.isSingular;

    let maxTol = 0;
    for (let k = 0; k < 5; k++) {
      if (cfg.tolPct[k] > maxTol) maxTol = cfg.tolPct[k];
    }
    // 固定座標軸範圍（對齊 mc_circuit_yield.c：基準 ±23%，超高自訂公差 >10% 才動態放寬）
    const halfSpan = maxTol > 10.0 ? 0.025 * maxTol : HIST_HALF_SPAN;
    const spanmA = Math.max(Math.abs(nom.i2mA) * halfSpan, 1e-3);
    this.histMin = nom.i2mA - spanmA;
    this.histMax = nom.i2mA + spanmA;
    this.binWidth = (this.histMax - this.histMin) / HIST_BINS;

    this.samples = new Float64Array(cfg.trials);
    this.histCounts = new Uint32Array(HIST_BINS);
    this.startPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
  }

  getCompleted(): number {
    return this.completed;
  }

  isDone(): boolean {
    return this.completed >= this.cfg.trials;
  }

  /** 執行最多 count 次試驗（不重設狀態） */
  step(count: number): number {
    if (!this.isValidSpec || this.completed >= this.cfg.trials) return 0;
    const target = Math.min(this.cfg.trials, this.completed + count);
    const { circuit, tolPct, distribution, truncate } = this.cfg;
    const rNom = circuit.rNom;
    const rAct: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    const deltas: [number, number, number, number, number] = [0, 0, 0, 0, 0];

    let ran = 0;
    for (let t = this.completed; t < target; t++) {
      for (let k = 0; k < 5; k++) {
        const dPct = this.rng.sampleDeltaPct(tolPct[k], distribution, truncate);
        deltas[k] = dPct;
        let rk = rNom[k] * (1.0 + dPct / 100.0);
        if (rk <= 0.0) {
          rk = 1e-6;
          this.nonPositiveClampCount++;
        }
        rAct[k] = rk;
      }

      const amps = solveCircuitAmps(rAct, circuit.v1, circuit.v2);
      const i1mA = amps ? amps[0] * 1000.0 : NaN;
      const i2mA = amps ? amps[1] * 1000.0 : NaN;
      const i3mA = amps ? amps[2] * 1000.0 : NaN;

      this.samples[t] = i2mA;
      const isPass = i2mA >= this.specLowmA && i2mA <= this.specHighmA;
      if (isPass) {
        this.passCount++;
      }

      // 嚴格比照原版 C：僅取前 SCATTER_MAX_PTS = 3,000 筆，不消耗任何額外亂數
      if (t < SCATTER_MAX_PTS) {
        this.scatter.push({
          deltasPct: [deltas[0], deltas[1], deltas[2], deltas[3], deltas[4]],
          i2mA,
          isPass,
        });
      }

      let bin: number;
      if (i2mA <= this.histMin) {
        bin = 0;
      } else if (i2mA >= this.histMax) {
        bin = HIST_BINS - 1;
      } else {
        bin = Math.floor((i2mA - this.histMin) / this.binWidth);
        if (bin >= HIST_BINS) bin = HIST_BINS - 1;
      }
      this.histCounts[bin]++;

      const nNow = t + 1;
      if (this.convIdx < CONV_POINTS.length && nNow === CONV_POINTS[this.convIdx]) {
        const ci = wilsonInterval(this.passCount, nNow);
        this.convergence.push({
          n: nNow,
          yieldPct: ci.yieldPct,
          lowPct: ci.lowPct,
          highPct: ci.highPct,
        });
        this.convIdx++;
      }

      if (t === target - 1) {
        this.lastTrial = {
          trialIndex: nNow,
          rActual: [rAct[0], rAct[1], rAct[2], rAct[3], rAct[4]],
          i1mA,
          i2mA,
          i3mA,
          isPass,
        };
      }
      ran++;
    }

    this.completed = target;
    return ran;
  }

  /** 取得目前進度的聚合快照（不含原始 20 萬陣列） */
  buildSnapshot(finalizeStats: boolean): SimulationSummary {
    const n = this.completed;
    const bins: HistogramBin[] = new Array(HIST_BINS);
    for (let b = 0; b < HIST_BINS; b++) {
      const count = this.histCounts[b];
      bins[b] = {
        center: this.histMin + (b + 0.5) * this.binWidth,
        relPct: n > 0 ? (100.0 * count) / n : 0,
        count,
      };
    }

    const wilson = wilsonInterval(this.passCount, n);
    let meanmA = 0;
    let stdmA = 0;
    let minmA = 0;
    let p5mA = 0;
    let medianmA = 0;
    let p95mA = 0;
    let maxmA = 0;

    if (finalizeStats && n > 0) {
      const ms = computeMeanStd(this.samples, n);
      meanmA = ms.mean;
      stdmA = ms.std;
      // 僅於最終結束時排序一次（Worker 內單份 Float64Array）
      const view = this.samples.subarray(0, n);
      view.sort();
      minmA = view[0];
      p5mA = getPercentile(view, n, 0.05);
      medianmA = getPercentile(view, n, 0.5);
      p95mA = getPercentile(view, n, 0.95);
      maxmA = view[n - 1];
    }

    const nowPerf = typeof performance !== 'undefined' ? performance.now() : Date.now();
    return {
      trials: n,
      passCount: this.passCount,
      failCount: n - this.passCount,
      wilson,
      meanmA,
      stdmA,
      minmA,
      p5mA,
      medianmA,
      p95mA,
      maxmA,
      histMin: this.histMin,
      histMax: this.histMax,
      bins,
      convergence: this.convergence.slice(),
      scatter: this.scatter.slice(),
      nonPositiveClampCount: this.nonPositiveClampCount,
      elapsedMs: Math.max(0, nowPerf - this.startPerf),
      lastTrial: this.lastTrial,
    };
  }
}

/** 瞬間完整執行單組模擬（內部直接委派給 MonteCarloStepper） */
export function runSingleSimulation(cfg: SingleSimOptions): SimulationSummary {
  const stepper = new MonteCarloStepper(cfg);
  stepper.step(cfg.trials);
  return stepper.buildSnapshot(true);
}
