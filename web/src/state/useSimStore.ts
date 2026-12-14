import { create } from 'zustand';
import baseline from '../data/baseline.json';
import { DEFAULT_CIRCUIT } from '../engine/kvl';
import {
  DEFAULT_GRADE_PRICE,
  formatGradesLabel,
  gradesToIndex,
  gradesToTol,
} from '../engine/pareto';
import { FIXED_SEED } from '../engine/rng';
import type {
  CircuitParams,
  DistributionMode,
  GradeIdx,
  Grades5,
  SimulationSummary,
  SweepYieldEntry,
  Vec5,
} from '../engine/types';
import type { WorkerRequest, WorkerResponse } from '../workers/mcWorker';
import {
  DEFAULT_FIXED_COST,
  DEFAULT_GRADES,
  DEFAULT_TRIALS,
  DEFAULT_YIELD_THRESHOLD,
  type TabId,
  decodeSearchToState,
  encodeStateToSearch,
} from './urlSync';

export type ThemeMode = 'light' | 'dark';

export interface SimProvenance {
  isBaseline: boolean;
  configLabel: string;
  distribution: DistributionMode;
  truncate: boolean;
  trials: number;
  seed: number;
  circuitHash: string;
}

export interface PkSlot {
  id: string;
  label: string;
  grades: Grades5;
  customUniformTolPct: number | null;
  summary: SimulationSummary | null;
  provenance: SimProvenance | null;
}

const BASELINE_SWEEP_ENTRIES: SweepYieldEntry[] = baseline.paretoAll.map((row) => ({
  index: row.index,
  grades: row.grades as Grades5,
  label: row.label,
  yieldPct: row.yieldPct,
  passCount: row.passCount,
  trials: baseline.sweepTrials,
}));

export function computeCircuitHash(
  circuit: CircuitParams,
  distribution: DistributionMode,
  truncate: boolean
): string {
  const effectiveTrunc = distribution === 'uniform' ? false : truncate;
  return [
    circuit.rNom.map((x) => x.toFixed(4)).join(','),
    circuit.v1.toFixed(4),
    circuit.v2.toFixed(4),
    circuit.specTolPct.toFixed(4),
    distribution,
    effectiveTrunc ? '1' : '0',
  ].join('|');
}

export function computeSimParamsHash(
  circuit: CircuitParams,
  grades: Grades5,
  customUniformTolPct: number | null,
  distribution: DistributionMode,
  truncate: boolean,
  trials: number,
  seed: number
): string {
  return [
    computeCircuitHash(circuit, distribution, truncate),
    customUniformTolPct !== null ? `u:${customUniformTolPct.toFixed(2)}` : `g:${grades.join('')}`,
    String(trials),
    String(seed >>> 0),
  ].join('#');
}

export const BASELINE_CIRCUIT_HASH = computeCircuitHash(DEFAULT_CIRCUIT, 'uniform', false);

export function isBaselineState(st: {
  circuit: CircuitParams;
  distribution: DistributionMode;
  truncate: boolean;
  seed: number;
  customUniformTolPct: number | null;
  fixedCost: number;
  unitPrices: [number, number, number];
}): boolean {
  const circuitHash = computeCircuitHash(st.circuit, st.distribution, st.truncate);
  return (
    circuitHash === BASELINE_CIRCUIT_HASH &&
    st.seed === FIXED_SEED &&
    st.customUniformTolPct === null &&
    Math.abs(st.fixedCost - 20) < 1e-6 &&
    st.unitPrices.every((p, idx) => Math.abs(p - DEFAULT_GRADE_PRICE[idx]) < 1e-6) &&
    st.circuit.rNom.every((r, idx) => Math.abs(r - DEFAULT_CIRCUIT.rNom[idx]) < 1e-6)
  );
}

export function getStage2BaselineRngState(
  circuitHash: string,
  grades: Grades5,
  customUniformTolPct: number | null,
  trials: number,
  seed: number
): number | undefined {
  if (
    circuitHash !== BASELINE_CIRCUIT_HASH ||
    customUniformTolPct !== null ||
    trials !== baseline.deepTrials ||
    seed !== FIXED_SEED
  ) {
    return undefined;
  }
  const key = grades.join('');
  if (key === '22222') return baseline.stage2StartRngStates[0];
  if (key === '22211') return baseline.stage2StartRngStates[1];
  if (key === '11111') return baseline.stage2StartRngStates[2];
  if (key === '00000') return baseline.stage2StartRngStates[3];
  return undefined;
}

export interface SimStore {
  tab: TabId;
  theme: ThemeMode;
  showHeatmap: boolean;
  heatmapWeighted: boolean;
  scatterResistorIdx: number;
  histOverlayPreset: 'none' | 'all1' | 'all5' | 'all10';
  demoActive: boolean;
  demoStep: number;
  codeDrawerKey: string | null;

  grades: Grades5;
  customUniformTolPct: number | null;
  circuit: CircuitParams;
  distribution: DistributionMode;
  truncate: boolean;
  trials: number;
  seed: number;

  fixedCost: number;
  unitPrices: [number, number, number];
  yieldThresholdPct: number;

  // 單組模擬執行狀態與嚴格 provenance 綁定
  simRunId: number;
  simStatus: 'idle' | 'running' | 'paused' | 'done' | 'error';
  simError: string | null;
  simSpeed: 1 | 2 | 5;
  simSummary: SimulationSummary | null;
  simParamsHash: string;      // 正在執行／最新目標參數雜湊
  simResultHash: string;      // simSummary 實際對應之參數雜湊
  simResultMeta: SimProvenance | null;

  // 243 組合柏拉圖快取（sweepTrials/sweepSeed 僅於 sweep_done 時更新）
  sweepEntries: SweepYieldEntry[];
  sweepCircuitHash: string;
  sweepTrials: number;
  sweepSeed: number;
  sweepRunning: boolean;
  sweepRunId: number;
  sweepProgress: { completed: number; total: number } | null;

  pkSlots: PkSlot[];

  setTab: (tab: TabId) => void;
  toggleTheme: () => void;
  setShowHeatmap: (show: boolean) => void;
  setHeatmapWeighted: (weighted: boolean) => void;
  setScatterResistorIdx: (idx: number) => void;
  setHistOverlayPreset: (preset: 'none' | 'all1' | 'all5' | 'all10') => void;
  setCodeDrawerKey: (key: string | null) => void;

  setResistorGrade: (resistorIdx: number, grade: GradeIdx) => void;
  setAllGrades: (grades: Grades5, autoRun?: boolean) => void;
  setCustomUniformTol: (tolPct: number | null) => void;
  setCircuit: (patch: Partial<CircuitParams>) => void;
  setDistribution: (dist: DistributionMode) => void;
  setTruncate: (trunc: boolean) => void;
  setTrials: (trials: number) => void;
  setSeed: (seed: number) => void;
  randomizeSeed: () => void;
  setFixedCost: (f: number) => void;
  setUnitPrices: (prices: [number, number, number]) => void;
  setYieldThresholdPct: (thr: number) => void;
  resetToBaseline: () => void;

  runSimulation: (animated: boolean) => void;
  pauseSimulation: () => void;
  resumeSimulation: () => void;
  instantFinishSimulation: () => void;
  setSimSpeed: (speed: 1 | 2 | 5) => void;

  startParetoResweep: (trialsPerComb: 10000 | 50000) => void;
  cancelParetoResweep: () => void;

  toggleDemoMode: () => void;
  setDemoStep: (step: number) => void;

  pinCurrentToPk: () => void;
  removePkSlot: (id: string) => void;
  loadPkSlot: (id: string) => void;
}

let workerSingleton: Worker | null = null;
let nextRunId = 1;
let urlDebounceTimer: ReturnType<typeof setTimeout> | null = null;
let simCoalesceTimer: ReturnType<typeof setTimeout> | null = null;
const pendingMetaByRunId = new Map<number, SimProvenance>();

function scheduleUrlReplace(state: SimStore): void {
  if (typeof window === 'undefined') return;
  if (urlDebounceTimer) clearTimeout(urlDebounceTimer);
  urlDebounceTimer = setTimeout(() => {
    const search = encodeStateToSearch({
      tab: state.tab,
      grades: state.grades,
      circuit: state.circuit,
      distribution: state.distribution,
      truncate: state.truncate,
      trials: state.trials,
      seed: state.seed,
      fixedCost: state.fixedCost,
      unitPrices: state.unitPrices,
      yieldThresholdPct: state.yieldThresholdPct,
      customUniformTolPct: state.customUniformTolPct,
    });
    const nextUrl = `${window.location.pathname}${search}${window.location.hash}`;
    window.history.replaceState(null, '', nextUrl);
  }, 300);
}

function getInitialTheme(): ThemeMode {
  if (typeof document !== 'undefined') {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark') return 'dark';
  }
  return 'light';
}

const initialFromUrl =
  typeof window !== 'undefined' ? decodeSearchToState(window.location.search) : {};

const DEFAULT_PK_SLOTS: PkSlot[] = [
  { id: 'all1', label: '全 ±1% (1/1/1/1/1)', grades: [2, 2, 2, 2, 2], customUniformTolPct: null, summary: null, provenance: null },
  { id: 'zero', label: '零缺陷 (1/1/1/1/5)', grades: [2, 2, 2, 2, 1], customUniformTolPct: null, summary: null, provenance: null },
  { id: 'champ', label: '總成本冠軍 (1/1/1/5/5)', grades: [2, 2, 2, 1, 1], customUniformTolPct: null, summary: null, provenance: null },
  { id: 'all5', label: '全 ±5% (5/5/5/5/5)', grades: [1, 1, 1, 1, 1], customUniformTolPct: null, summary: null, provenance: null },
];

export const useSimStore = create<SimStore>((set, get) => {
  const getWorker = (): Worker => {
    if (!workerSingleton) {
      workerSingleton = new Worker(new URL('../workers/mcWorker.ts', import.meta.url), {
        type: 'module',
      });
      workerSingleton.onmessage = handleWorkerMessage;
      workerSingleton.onerror = (err) => {
        set({
          simStatus: 'error',
          simError: err.message || 'Web Worker 執行發生異常',
          sweepRunning: false,
          sweepProgress: null,
        });
      };
    }
    return workerSingleton;
  };

  const handleWorkerMessage = (ev: MessageEvent<WorkerResponse>) => {
    const msg = ev.data;
    const st = get();

    if (msg.type === 'error') {
      if (msg.runId === st.simRunId) {
        pendingMetaByRunId.delete(msg.runId);
        set({ simStatus: 'error', simError: msg.message });
      }
      if (msg.runId === st.sweepRunId) {
        set({ sweepRunning: false, sweepProgress: null, simError: msg.message });
      }
      return;
    }

    if (msg.type === 'single_frame') {
      if (msg.runId !== st.simRunId || msg.paramsHash !== st.simParamsHash) {
        return;
      }
      const meta = pendingMetaByRunId.get(msg.runId) ?? st.simResultMeta;
      if (msg.done) pendingMetaByRunId.delete(msg.runId);
      set({
        simSummary: msg.summary,
        simResultHash: msg.paramsHash,
        simResultMeta: meta,
        simStatus: msg.done ? 'done' : 'running',
        simError: null,
      });
      return;
    }

    if (msg.type === 'sweep_progress') {
      if (msg.runId !== st.sweepRunId) return;
      set({
        sweepProgress: { completed: msg.completedCombs, total: msg.totalCombs },
      });
      return;
    }

    if (msg.type === 'sweep_done') {
      if (msg.runId !== st.sweepRunId) return;
      // 僅於 sweep 成功完成且 runId 仍有效時，一併更新 entries、trials、seed
      set({
        sweepEntries: msg.entries,
        sweepCircuitHash: msg.paramsHash,
        sweepTrials: msg.trialsPerComb,
        sweepSeed: msg.seed,
        sweepRunning: false,
        sweepProgress: null,
      });
      return;
    }

    if (msg.type === 'cancelled') {
      pendingMetaByRunId.delete(msg.runId);
      if (msg.runId === st.sweepRunId) {
        set({ sweepRunning: false, sweepProgress: null });
      }
    }
  };

  const dispatchSingleSim = (animated: boolean) => {
    if (simCoalesceTimer) {
      clearTimeout(simCoalesceTimer);
      simCoalesceTimer = null;
    }
    const st = get();
    const runId = nextRunId++;
    const circuitHash = computeCircuitHash(st.circuit, st.distribution, st.truncate);
    const paramsHash = computeSimParamsHash(
      st.circuit,
      st.grades,
      st.customUniformTolPct,
      st.distribution,
      st.truncate,
      st.trials,
      st.seed
    );
    const tolPct: Vec5 =
      st.customUniformTolPct !== null
        ? [
            st.customUniformTolPct,
            st.customUniformTolPct,
            st.customUniformTolPct,
            st.customUniformTolPct,
            st.customUniformTolPct,
          ]
        : gradesToTol(st.grades);

    const initialRngState = getStage2BaselineRngState(
      circuitHash,
      st.grades,
      st.customUniformTolPct,
      st.trials,
      st.seed
    );

    const meta: SimProvenance = {
      isBaseline: isBaselineState(st),
      configLabel:
        st.customUniformTolPct !== null
          ? `Mode3 ±${st.customUniformTolPct}%`
          : formatGradesLabel(st.grades),
      distribution: st.distribution,
      truncate: st.distribution === 'uniform' ? false : st.truncate,
      trials: st.trials,
      seed: st.seed,
      circuitHash,
    };
    pendingMetaByRunId.set(runId, meta);
    // 清理過舊的 pendingMeta 防止堆積
    if (pendingMetaByRunId.size > 12) {
      const oldest = pendingMetaByRunId.keys().next().value;
      if (oldest !== undefined) pendingMetaByRunId.delete(oldest);
    }

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    set({
      simRunId: runId,
      simParamsHash: paramsHash,
      simStatus: 'running',
      simError: null,
    });

    getWorker().postMessage({
      type: 'start_single',
      runId,
      paramsHash,
      animated: animated && !prefersReduced,
      speed: st.simSpeed,
      options: {
        circuit: st.circuit,
        tolPct,
        distribution: st.distribution,
        truncate: st.truncate,
        trials: st.trials,
        seed: st.seed,
        initialRngState,
      },
    } satisfies WorkerRequest);
  };

  /** 快速連續改參數時合併請求（60ms coalescing），避免 Worker 佇列積壓 */
  const scheduleCoalescedSim = () => {
    const st = get();
    const paramsHash = computeSimParamsHash(
      st.circuit,
      st.grades,
      st.customUniformTolPct,
      st.distribution,
      st.truncate,
      st.trials,
      st.seed
    );
    // 立即更新目標 simParamsHash，讓 UI 立刻感知舊結果已過期（不並排錯誤配對）
    set({ simParamsHash: paramsHash, simStatus: 'running', simError: null });
    if (simCoalesceTimer) clearTimeout(simCoalesceTimer);
    simCoalesceTimer = setTimeout(() => {
      simCoalesceTimer = null;
      dispatchSingleSim(false);
    }, 60);
  };

  const invalidateRunningSweep = () => {
    const st = get();
    if (st.sweepRunning) {
      const oldId = st.sweepRunId;
      // 遞增 sweepRunId 確保遲到之 sweep_done 絕不復活覆寫畫面
      set({ sweepRunId: nextRunId++, sweepRunning: false, sweepProgress: null });
      getWorker().postMessage({ type: 'cancel', runId: oldId } satisfies WorkerRequest);
    }
  };

  return {
    tab: initialFromUrl.tab ?? 'mc',
    theme: getInitialTheme(),
    showHeatmap: true,
    heatmapWeighted: false,
    scatterResistorIdx: 2,
    histOverlayPreset: 'all5',
    demoActive: false,
    demoStep: 0,
    codeDrawerKey: null,

    grades: initialFromUrl.grades ?? ([...DEFAULT_GRADES] as Grades5),
    customUniformTolPct: initialFromUrl.customUniformTolPct ?? null,
    circuit: initialFromUrl.circuit ?? {
      rNom: [...DEFAULT_CIRCUIT.rNom] as Vec5,
      v1: DEFAULT_CIRCUIT.v1,
      v2: DEFAULT_CIRCUIT.v2,
      specTolPct: DEFAULT_CIRCUIT.specTolPct,
    },
    distribution: initialFromUrl.distribution ?? 'uniform',
    truncate: initialFromUrl.truncate ?? false,
    trials: initialFromUrl.trials ?? DEFAULT_TRIALS,
    seed: initialFromUrl.seed ?? FIXED_SEED,

    fixedCost: initialFromUrl.fixedCost ?? DEFAULT_FIXED_COST,
    unitPrices: initialFromUrl.unitPrices ?? ([...DEFAULT_GRADE_PRICE] as [number, number, number]),
    yieldThresholdPct: initialFromUrl.yieldThresholdPct ?? DEFAULT_YIELD_THRESHOLD,

    simRunId: 0,
    simStatus: 'idle',
    simError: null,
    simSpeed: 2,
    simSummary: null,
    simParamsHash: '',
    simResultHash: '',
    simResultMeta: null,

    sweepEntries: BASELINE_SWEEP_ENTRIES,
    sweepCircuitHash: BASELINE_CIRCUIT_HASH,
    sweepTrials: baseline.sweepTrials,
    sweepSeed: baseline.seed,
    sweepRunning: false,
    sweepRunId: 0,
    sweepProgress: null,

    pkSlots: DEFAULT_PK_SLOTS,

    setTab: (tab) => {
      set({ tab });
      scheduleUrlReplace(get());
    },

    toggleTheme: () => {
      const next: ThemeMode = get().theme === 'light' ? 'dark' : 'light';
      if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', next);
      }
      try {
        window.localStorage.setItem('mc-theme', next);
      } catch {
        // 忽略無痕模式例外
      }
      set({ theme: next });
    },

    setShowHeatmap: (showHeatmap) => set({ showHeatmap }),
    setHeatmapWeighted: (heatmapWeighted) => set({ heatmapWeighted }),
    setScatterResistorIdx: (scatterResistorIdx) => set({ scatterResistorIdx }),
    setHistOverlayPreset: (histOverlayPreset) => set({ histOverlayPreset }),
    setCodeDrawerKey: (codeDrawerKey) => set({ codeDrawerKey }),

    setResistorGrade: (resistorIdx, grade) => {
      const next = [...get().grades] as Grades5;
      next[resistorIdx] = grade;
      set({ grades: next, customUniformTolPct: null });
      scheduleUrlReplace(get());
      scheduleCoalescedSim();
    },

    setAllGrades: (grades, autoRun = true) => {
      set({ grades: [...grades] as Grades5, customUniformTolPct: null });
      scheduleUrlReplace(get());
      if (autoRun) dispatchSingleSim(false);
    },

    setCustomUniformTol: (customUniformTolPct) => {
      set({ customUniformTolPct });
      scheduleUrlReplace(get());
      scheduleCoalescedSim();
    },

    setCircuit: (patch) => {
      set((st) => ({
        circuit: {
          ...st.circuit,
          ...patch,
          rNom: patch.rNom ? ([...patch.rNom] as Vec5) : st.circuit.rNom,
        },
      }));
      scheduleUrlReplace(get());
      scheduleCoalescedSim();
    },

    setDistribution: (distribution) => {
      set({ distribution });
      scheduleUrlReplace(get());
      scheduleCoalescedSim();
    },

    setTruncate: (truncate) => {
      set({ truncate });
      scheduleUrlReplace(get());
      scheduleCoalescedSim();
    },

    setTrials: (trials) => {
      set({ trials });
      scheduleUrlReplace(get());
      scheduleCoalescedSim();
    },

    setSeed: (seed) => {
      set({ seed: Math.floor(Math.max(0, Math.min(4294967295, seed))) >>> 0 });
      scheduleUrlReplace(get());
      scheduleCoalescedSim();
    },

    randomizeSeed: () => {
      const randSeed = Math.floor(Math.random() * 900000) + 100000;
      set({ seed: randSeed });
      scheduleUrlReplace(get());
      dispatchSingleSim(false);
    },

    setFixedCost: (fixedCost) => {
      set({ fixedCost });
      scheduleUrlReplace(get());
    },

    setUnitPrices: (unitPrices) => {
      set({ unitPrices });
      scheduleUrlReplace(get());
    },

    setYieldThresholdPct: (yieldThresholdPct) => {
      set({ yieldThresholdPct });
      scheduleUrlReplace(get());
    },

    resetToBaseline: () => {
      invalidateRunningSweep();
      set({
        grades: [...DEFAULT_GRADES] as Grades5,
        customUniformTolPct: null,
        circuit: {
          rNom: [...DEFAULT_CIRCUIT.rNom] as Vec5,
          v1: DEFAULT_CIRCUIT.v1,
          v2: DEFAULT_CIRCUIT.v2,
          specTolPct: DEFAULT_CIRCUIT.specTolPct,
        },
        distribution: 'uniform',
        truncate: false,
        trials: DEFAULT_TRIALS,
        seed: FIXED_SEED,
        fixedCost: DEFAULT_FIXED_COST,
        unitPrices: [...DEFAULT_GRADE_PRICE] as [number, number, number],
        yieldThresholdPct: DEFAULT_YIELD_THRESHOLD,
        sweepEntries: BASELINE_SWEEP_ENTRIES,
        sweepCircuitHash: BASELINE_CIRCUIT_HASH,
        sweepTrials: baseline.sweepTrials,
        sweepSeed: baseline.seed,
      });
      scheduleUrlReplace(get());
      dispatchSingleSim(false);
    },

    runSimulation: (animated) => dispatchSingleSim(animated),

    pauseSimulation: () => {
      const st = get();
      if (st.simStatus !== 'running') return;
      getWorker().postMessage({ type: 'pause', runId: st.simRunId } satisfies WorkerRequest);
      set({ simStatus: 'paused' });
    },

    resumeSimulation: () => {
      const st = get();
      if (st.simStatus !== 'paused') return;
      getWorker().postMessage({
        type: 'resume',
        runId: st.simRunId,
        speed: st.simSpeed,
      } satisfies WorkerRequest);
      set({ simStatus: 'running' });
    },

    instantFinishSimulation: () => {
      const st = get();
      if (st.simStatus !== 'running' && st.simStatus !== 'paused') return;
      getWorker().postMessage({
        type: 'instant_finish',
        runId: st.simRunId,
      } satisfies WorkerRequest);
    },

    setSimSpeed: (simSpeed) => {
      set({ simSpeed });
      const st = get();
      // 使用專用 set_speed 訊息，絕不透過 resume 重複排程 timer
      if (st.simStatus === 'running' || st.simStatus === 'paused') {
        getWorker().postMessage({
          type: 'set_speed',
          runId: st.simRunId,
          speed: simSpeed,
        } satisfies WorkerRequest);
      }
    },

    startParetoResweep: (trialsPerComb) => {
      const st = get();
      const runId = nextRunId++;
      const circuitHash = computeCircuitHash(st.circuit, st.distribution, st.truncate);
      // 不提前覆寫 sweepTrials / sweepSeed，待 sweep_done 才原子套用
      set({
        sweepRunning: true,
        sweepRunId: runId,
        sweepProgress: { completed: 0, total: 243 },
      });
      getWorker().postMessage({
        type: 'start_sweep',
        runId,
        paramsHash: circuitHash,
        circuit: st.circuit,
        distribution: st.distribution,
        truncate: st.truncate,
        trialsPerComb,
        seed: st.seed,
      } satisfies WorkerRequest);
    },

    cancelParetoResweep: () => {
      invalidateRunningSweep();
    },

    toggleDemoMode: () => {
      const next = !get().demoActive;
      if (next) {
        // P0-4：進入課堂 Demo 模式強制回到報告基準，確保講稿數字與畫面 100% 一致
        get().resetToBaseline();
        set({ demoActive: true, demoStep: 0 });
        get().setDemoStep(0);
      } else {
        set({ demoActive: false });
      }
    },

    setDemoStep: (step) => {
      const clamped = Math.max(0, Math.min(3, step));
      set({ demoStep: clamped });
      const st = get();
      if (clamped === 0) {
        st.setTab('mc');
        st.setAllGrades([1, 1, 1, 1, 1], false);
        st.runSimulation(true);
      } else if (clamped === 1) {
        st.setTab('mc');
        st.setAllGrades([2, 2, 2, 1, 1], false);
        st.runSimulation(true);
      } else if (clamped === 2) {
        st.setAllGrades([2, 2, 2, 2, 1], true);
        st.setTab('corners');
      } else if (clamped === 3) {
        st.setAllGrades([2, 2, 2, 1, 1], false);
        st.setFixedCost(20);
        st.setTab('pareto');
      }
    },

    pinCurrentToPk: () => {
      const st = get();
      // 僅於目前模擬結果已收斂且與當前參數一致時才釘選其 summary
      const isFreshDone =
        st.simStatus === 'done' &&
        st.simSummary !== null &&
        st.simResultHash === st.simParamsHash;
      const id =
        st.customUniformTolPct !== null
          ? `u-${st.customUniformTolPct}-${st.simParamsHash.slice(0, 8)}`
          : `g-${gradesToIndex(st.grades)}-${st.seed}`;
      const label =
        st.customUniformTolPct !== null
          ? `自訂等公差 ±${st.customUniformTolPct}%`
          : `自訂 (${formatGradesLabel(st.grades)})`;

      if (st.pkSlots.some((s) => s.id === id)) return;

      const nextSlots = [...st.pkSlots];
      if (nextSlots.length >= 4) nextSlots.pop();
      nextSlots.push({
        id,
        label,
        grades: [...st.grades] as Grades5,
        customUniformTolPct: st.customUniformTolPct,
        summary: isFreshDone ? st.simSummary : null,
        provenance: isFreshDone ? st.simResultMeta : null,
      });
      set({ pkSlots: nextSlots });
    },

    removePkSlot: (id) => {
      set((st) => ({ pkSlots: st.pkSlots.filter((s) => s.id !== id) }));
    },

    loadPkSlot: (id) => {
      const slot = get().pkSlots.find((s) => s.id === id);
      if (!slot) return;
      if (slot.customUniformTolPct !== null) {
        get().setCustomUniformTol(slot.customUniformTolPct);
      } else {
        get().setAllGrades(slot.grades, true);
      }
    },
  };
});
