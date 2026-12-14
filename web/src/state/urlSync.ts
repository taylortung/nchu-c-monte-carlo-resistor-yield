import { DEFAULT_CIRCUIT } from '../engine/kvl';
import { DEFAULT_GRADE_PRICE } from '../engine/pareto';
import { FIXED_SEED } from '../engine/rng';
import type { CircuitParams, DistributionMode, GradeIdx, Grades5, Vec5 } from '../engine/types';

export type TabId = 'mc' | 'pareto' | 'corners' | 'parity';

export interface ShareableState {
  tab: TabId;
  grades: Grades5;
  circuit: CircuitParams;
  distribution: DistributionMode;
  truncate: boolean;
  trials: number;
  seed: number;
  fixedCost: number;
  unitPrices: [number, number, number];
  yieldThresholdPct: number;
  customUniformTolPct: number | null;
}

export const DEFAULT_GRADES: Grades5 = [2, 2, 2, 1, 1]; // 1/1/1/5/5（整板總成本冠軍）
export const DEFAULT_TRIALS = 200000;
export const DEFAULT_FIXED_COST = 20;
export const DEFAULT_YIELD_THRESHOLD = 95;

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.min(max, Math.max(min, v));
}

function parseNum(raw: string | null, fallback: number, min: number, max: number): number {
  if (raw === null || raw.trim() === '') return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return clamp(n, min, max);
}

/** 編碼 5 碼等級索引，例如 [2,2,2,1,1] -> "22211" */
export function encodeGrades(grades: Grades5): string {
  return grades.join('');
}

export function decodeGrades(raw: string | null): Grades5 {
  if (!raw || !/^[012]{5}$/.test(raw)) return [...DEFAULT_GRADES] as Grades5;
  return raw.split('').map((c) => Number(c) as GradeIdx) as Grades5;
}

export function encodeStateToSearch(state: ShareableState, includeDefaults = false): string {
  const params = new URLSearchParams();
  params.set('v', '1');

  const cfgStr = encodeGrades(state.grades);
  if (includeDefaults || cfgStr !== encodeGrades(DEFAULT_GRADES)) {
    params.set('cfg', cfgStr);
  }
  if (includeDefaults || state.tab !== 'mc') {
    params.set('tab', state.tab);
  }
  if (includeDefaults || state.distribution !== 'uniform') {
    params.set('dist', state.distribution);
  }
  if (state.truncate) {
    params.set('trunc', '1');
  }
  if (includeDefaults || state.trials !== DEFAULT_TRIALS) {
    params.set('N', String(state.trials));
  }
  if (includeDefaults || state.seed !== FIXED_SEED) {
    params.set('seed', String(state.seed));
  }
  if (includeDefaults || Math.abs(state.fixedCost - DEFAULT_FIXED_COST) > 1e-6) {
    params.set('F', String(Math.round(state.fixedCost * 100) / 100));
  }
  if (Math.abs(state.yieldThresholdPct - DEFAULT_YIELD_THRESHOLD) > 1e-6) {
    params.set('thr', String(state.yieldThresholdPct));
  }
  if (state.customUniformTolPct !== null) {
    params.set('utol', String(state.customUniformTolPct));
  }

  const rDiff = state.circuit.rNom.some(
    (r, idx) => Math.abs(r - DEFAULT_CIRCUIT.rNom[idx]) > 1e-6
  );
  if (rDiff) {
    params.set('R', state.circuit.rNom.join(','));
  }
  if (Math.abs(state.circuit.v1 - DEFAULT_CIRCUIT.v1) > 1e-6) {
    params.set('v1', String(state.circuit.v1));
  }
  if (Math.abs(state.circuit.v2 - DEFAULT_CIRCUIT.v2) > 1e-6) {
    params.set('v2', String(state.circuit.v2));
  }
  if (Math.abs(state.circuit.specTolPct - DEFAULT_CIRCUIT.specTolPct) > 1e-6) {
    params.set('spec', String(state.circuit.specTolPct));
  }

  const pDiff = state.unitPrices.some(
    (p, idx) => Math.abs(p - DEFAULT_GRADE_PRICE[idx]) > 1e-6
  );
  if (pDiff) {
    params.set('P', state.unitPrices.join(','));
  }

  // 若只剩 v=1（完全等於預設狀態），回傳空字串保持網址潔淨
  if ([...params.keys()].length === 1 && !includeDefaults) {
    return '';
  }
  return `?${params.toString()}`;
}

export function decodeSearchToState(search: string): Partial<ShareableState> {
  const params = new URLSearchParams(search);
  if ([...params.keys()].length === 0) return {};

  const tabRaw = params.get('tab');
  const tab: TabId =
    tabRaw === 'mc' || tabRaw === 'pareto' || tabRaw === 'corners' || tabRaw === 'parity'
      ? tabRaw
      : 'mc';

  const distRaw = params.get('dist');
  const distribution: DistributionMode =
    distRaw === 'uniform' ||
    distRaw === 'gaussian_3sigma' ||
    distRaw === 'gaussian_var_matched'
      ? distRaw
      : 'uniform';

  const rRaw = params.get('R');
  let rNom: Vec5 = [...DEFAULT_CIRCUIT.rNom] as Vec5;
  if (rRaw) {
    const parts = rRaw.split(',').map(Number);
    if (parts.length === 5 && parts.every((x) => Number.isFinite(x))) {
      rNom = parts.map((x) => clamp(x, 1, 1e6)) as Vec5;
    }
  }

  const pRaw = params.get('P');
  let unitPrices: [number, number, number] = [...DEFAULT_GRADE_PRICE] as [
    number,
    number,
    number,
  ];
  if (pRaw) {
    const parts = pRaw.split(',').map(Number);
    if (parts.length === 3 && parts.every((x) => Number.isFinite(x))) {
      unitPrices = parts.map((x) => clamp(x, 0.01, 100)) as [number, number, number];
    }
  }

  const utolRaw = params.get('utol');
  const customUniformTolPct =
    utolRaw !== null && utolRaw.trim() !== ''
      ? parseNum(utolRaw, 5, 0.5, 45)
      : null;

  return {
    tab,
    grades: decodeGrades(params.get('cfg')),
    distribution,
    truncate: params.get('trunc') === '1',
    trials: Math.round(parseNum(params.get('N'), DEFAULT_TRIALS, 100, 200000)),
    seed: Math.floor(parseNum(params.get('seed'), FIXED_SEED, 0, 4294967295)) >>> 0,
    fixedCost: parseNum(params.get('F'), DEFAULT_FIXED_COST, 0, 500),
    yieldThresholdPct: parseNum(params.get('thr'), DEFAULT_YIELD_THRESHOLD, 50, 99.9),
    customUniformTolPct,
    unitPrices,
    circuit: {
      rNom,
      v1: parseNum(params.get('v1'), DEFAULT_CIRCUIT.v1, -100, 100),
      v2: parseNum(params.get('v2'), DEFAULT_CIRCUIT.v2, -100, 100),
      specTolPct: parseNum(params.get('spec'), DEFAULT_CIRCUIT.specTolPct, 0.1, 50),
    },
  };
}
