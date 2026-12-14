import { solveCircuitAmps, solveNominal } from '../engine/kvl';
import { MonteCarloStepper, type SingleSimOptions } from '../engine/monteCarlo';
import {
  TOTAL_COMBS,
  formatGradesLabel,
  gradesToTol,
  indexToGrades,
} from '../engine/pareto';
import { MsvcrtRng } from '../engine/rng';
import type {
  CircuitParams,
  DistributionMode,
  SimulationSummary,
  SweepYieldEntry,
} from '../engine/types';

export type WorkerRequest =
  | {
      type: 'start_single';
      runId: number;
      paramsHash: string;
      options: SingleSimOptions;
      animated: boolean;
      speed: number;
    }
  | { type: 'pause'; runId: number }
  | { type: 'resume'; runId: number; speed: number }
  | { type: 'set_speed'; runId: number; speed: number }
  | { type: 'instant_finish'; runId: number }
  | { type: 'cancel'; runId: number }
  | {
      type: 'start_sweep';
      runId: number;
      paramsHash: string;
      circuit: CircuitParams;
      distribution: DistributionMode;
      truncate: boolean;
      trialsPerComb: number;
      seed: number;
    };

export type WorkerResponse =
  | {
      type: 'single_frame';
      runId: number;
      paramsHash: string;
      summary: SimulationSummary;
      done: boolean;
    }
  | {
      type: 'sweep_progress';
      runId: number;
      paramsHash: string;
      completedCombs: number;
      totalCombs: number;
    }
  | {
      type: 'sweep_done';
      runId: number;
      paramsHash: string;
      entries: SweepYieldEntry[];
      trialsPerComb: number;
      seed: number;
      elapsedMs: number;
    }
  | {
      type: 'cancelled';
      runId: number;
    }
  | {
      type: 'error';
      runId: number;
      message: string;
    };

interface ActiveSingle {
  runId: number;
  paramsHash: string;
  stepper: MonteCarloStepper;
  paused: boolean;
  speed: number;
  timerId: ReturnType<typeof setTimeout> | null;
}

interface ActiveSweep {
  runId: number;
  paramsHash: string;
  circuit: CircuitParams;
  distribution: DistributionMode;
  truncate: boolean;
  trialsPerComb: number;
  seed: number;
  specLowmA: number;
  specHighmA: number;
  rng: MsvcrtRng;
  comb: number;
  entries: SweepYieldEntry[];
  startPerf: number;
  timerId: ReturnType<typeof setTimeout> | null;
}

let activeSingle: ActiveSingle | null = null;
let activeSweep: ActiveSweep | null = null;

function clearActiveSingle(): void {
  if (activeSingle?.timerId !== null && activeSingle?.timerId !== undefined) {
    clearTimeout(activeSingle.timerId);
  }
  activeSingle = null;
}

function clearActiveSweep(): void {
  if (activeSweep?.timerId !== null && activeSweep?.timerId !== undefined) {
    clearTimeout(activeSweep.timerId);
  }
  activeSweep = null;
}

function scheduleNextSingleFrame(): void {
  if (!activeSingle || activeSingle.paused) return;
  const ctx = activeSingle;
  // Idempotent guard：先清舊 timer，杜絕多重 timer 鏈疊加
  if (ctx.timerId !== null) {
    clearTimeout(ctx.timerId);
    ctx.timerId = null;
  }

  ctx.timerId = setTimeout(() => {
    if (!activeSingle || activeSingle.runId !== ctx.runId || activeSingle.paused) {
      return;
    }
    ctx.timerId = null;

    try {
      const doneSoFar = ctx.stepper.getCompleted();
      let maxStep: number;
      if (doneSoFar < 100) maxStep = Math.max(5, Math.round(10 * ctx.speed));
      else if (doneSoFar < 1000) maxStep = Math.round(50 * ctx.speed);
      else if (doneSoFar < 10000) maxStep = Math.round(450 * ctx.speed);
      else maxStep = Math.round(4500 * ctx.speed);

      const frameStart = performance.now();
      let stepped = 0;
      const subChunk = Math.min(250, maxStep);
      while (stepped < maxStep && !ctx.stepper.isDone()) {
        const n = Math.min(subChunk, maxStep - stepped);
        ctx.stepper.step(n);
        stepped += n;
        if (performance.now() - frameStart >= 8.0) break;
      }

      const isDone = ctx.stepper.isDone();
      const summary = ctx.stepper.buildSnapshot(isDone);
      self.postMessage({
        type: 'single_frame',
        runId: ctx.runId,
        paramsHash: ctx.paramsHash,
        summary,
        done: isDone,
      } satisfies WorkerResponse);

      if (isDone) {
        clearActiveSingle();
      } else {
        scheduleNextSingleFrame();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      clearActiveSingle();
      self.postMessage({ type: 'error', runId: ctx.runId, message: msg } satisfies WorkerResponse);
    }
  }, 16);
}

/** 分段非同步執行 243 組合掃描，每批讓出 event loop 讓 cancel 可即時生效 */
function scheduleNextSweepSlice(): void {
  if (!activeSweep) return;
  const sw = activeSweep;
  if (sw.timerId !== null) {
    clearTimeout(sw.timerId);
    sw.timerId = null;
  }

  sw.timerId = setTimeout(() => {
    if (!activeSweep || activeSweep.runId !== sw.runId) return;
    sw.timerId = null;

    try {
      const sliceStart = performance.now();
      const rAct: [number, number, number, number, number] = [0, 0, 0, 0, 0];

      while (sw.comb < TOTAL_COMBS) {
        const grades = indexToGrades(sw.comb);
        const tol = gradesToTol(grades);
        let passCount = 0;

        for (let t = 0; t < sw.trialsPerComb; t++) {
          for (let k = 0; k < 5; k++) {
            const dPct = sw.rng.sampleDeltaPct(tol[k], sw.distribution, sw.truncate);
            let rk = sw.circuit.rNom[k] * (1.0 + dPct / 100.0);
            if (rk <= 0.0) rk = 1e-6;
            rAct[k] = rk;
          }
          const amps = solveCircuitAmps(rAct, sw.circuit.v1, sw.circuit.v2);
          if (amps) {
            const i2mA = amps[1] * 1000.0;
            if (i2mA >= sw.specLowmA && i2mA <= sw.specHighmA) {
              passCount++;
            }
          }
        }

        sw.entries[sw.comb] = {
          index: sw.comb,
          grades,
          label: formatGradesLabel(grades),
          yieldPct: (100.0 * passCount) / sw.trialsPerComb,
          passCount,
          trials: sw.trialsPerComb,
        };
        sw.comb++;

        // 每 12ms 讓出 event loop，讓 cancel/single 訊息可立即插隊處理
        if (performance.now() - sliceStart >= 12.0) break;
      }

      self.postMessage({
        type: 'sweep_progress',
        runId: sw.runId,
        paramsHash: sw.paramsHash,
        completedCombs: sw.comb,
        totalCombs: TOTAL_COMBS,
      } satisfies WorkerResponse);

      if (sw.comb >= TOTAL_COMBS) {
        const donePayload: WorkerResponse = {
          type: 'sweep_done',
          runId: sw.runId,
          paramsHash: sw.paramsHash,
          entries: sw.entries,
          trialsPerComb: sw.trialsPerComb,
          seed: sw.seed,
          elapsedMs: performance.now() - sw.startPerf,
        };
        clearActiveSweep();
        self.postMessage(donePayload);
      } else {
        scheduleNextSweepSlice();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      clearActiveSweep();
      self.postMessage({ type: 'error', runId: sw.runId, message: msg } satisfies WorkerResponse);
    }
  }, 0);
}

self.onmessage = (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;

  if (msg.type === 'cancel') {
    if (activeSingle?.runId === msg.runId) {
      clearActiveSingle();
      self.postMessage({ type: 'cancelled', runId: msg.runId } satisfies WorkerResponse);
    }
    if (activeSweep?.runId === msg.runId) {
      clearActiveSweep();
      self.postMessage({ type: 'cancelled', runId: msg.runId } satisfies WorkerResponse);
    }
    return;
  }

  if (msg.type === 'pause') {
    if (activeSingle?.runId === msg.runId) {
      activeSingle.paused = true;
      if (activeSingle.timerId !== null) {
        clearTimeout(activeSingle.timerId);
        activeSingle.timerId = null;
      }
    }
    return;
  }

  if (msg.type === 'set_speed') {
    if (activeSingle?.runId === msg.runId) {
      activeSingle.speed = msg.speed;
    }
    return;
  }

  if (msg.type === 'resume') {
    if (activeSingle?.runId === msg.runId) {
      activeSingle.paused = false;
      activeSingle.speed = msg.speed;
      scheduleNextSingleFrame();
    }
    return;
  }

  if (msg.type === 'instant_finish') {
    if (activeSingle?.runId === msg.runId) {
      const ctx = activeSingle;
      if (ctx.timerId !== null) clearTimeout(ctx.timerId);
      ctx.stepper.step(Number.MAX_SAFE_INTEGER);
      const summary = ctx.stepper.buildSnapshot(true);
      clearActiveSingle();
      self.postMessage({
        type: 'single_frame',
        runId: ctx.runId,
        paramsHash: ctx.paramsHash,
        summary,
        done: true,
      } satisfies WorkerResponse);
    }
    return;
  }

  if (msg.type === 'start_single') {
    clearActiveSingle();
    try {
      const stepper = new MonteCarloStepper(msg.options);
      if (!msg.animated) {
        stepper.step(msg.options.trials);
        const summary = stepper.buildSnapshot(true);
        self.postMessage({
          type: 'single_frame',
          runId: msg.runId,
          paramsHash: msg.paramsHash,
          summary,
          done: true,
        } satisfies WorkerResponse);
        return;
      }

      activeSingle = {
        runId: msg.runId,
        paramsHash: msg.paramsHash,
        stepper,
        paused: false,
        speed: msg.speed,
        timerId: null,
      };
      scheduleNextSingleFrame();
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      self.postMessage({ type: 'error', runId: msg.runId, message: errMsg } satisfies WorkerResponse);
    }
    return;
  }

  if (msg.type === 'start_sweep') {
    clearActiveSweep();
    const nom = solveNominal(msg.circuit);
    if (!nom.isValidSpec || nom.isSingular) {
      self.postMessage({
        type: 'error',
        runId: msg.runId,
        message: '電路標稱電流無效或矩陣奇異，無法掃描 243 組合。',
      } satisfies WorkerResponse);
      return;
    }

    activeSweep = {
      runId: msg.runId,
      paramsHash: msg.paramsHash,
      circuit: msg.circuit,
      distribution: msg.distribution,
      truncate: msg.truncate,
      trialsPerComb: msg.trialsPerComb,
      seed: msg.seed,
      specLowmA: nom.specLowmA,
      specHighmA: nom.specHighmA,
      rng: new MsvcrtRng(msg.seed),
      comb: 0,
      entries: new Array(TOTAL_COMBS),
      startPerf: performance.now(),
      timerId: null,
    };
    scheduleNextSweepSlice();
  }
};
