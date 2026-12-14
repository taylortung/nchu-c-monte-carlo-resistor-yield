export type GradeIdx = 0 | 1 | 2; // 0 = ±10%, 1 = ±5%, 2 = ±1%

export type Grades5 = [GradeIdx, GradeIdx, GradeIdx, GradeIdx, GradeIdx];

export type Vec5 = [number, number, number, number, number];

export type DistributionMode = 'uniform' | 'gaussian_3sigma' | 'gaussian_var_matched';

export interface CircuitParams {
  rNom: Vec5;
  v1: number;
  v2: number;
  specTolPct: number;
}

export interface NominalSolution {
  i1mA: number;
  i2mA: number;
  i3mA: number;
  specLowmA: number;
  specHighmA: number;
  isValidSpec: boolean;
  isSingular: boolean;
}

export interface SensitivityItem {
  resistorIdx: number; // 0..4
  name: string;        // R1..R5
  rNom: number;
  sensPctPer1Pct: number;
  equalTolVarSharePct: number;
  weightedVarSharePct: number;
}

export interface WilsonCI {
  yieldPct: number;
  lowPct: number;
  highPct: number;
  passCount: number;
  failCount: number;
  trials: number;
}

export interface HistogramBin {
  center: number;
  relPct: number;
  count: number;
}

export interface ConvergencePoint {
  n: number;
  yieldPct: number;
  lowPct: number;
  highPct: number;
}

export interface ScatterSample {
  /** 5 顆電阻當次偏移量 (%)，供即時切換 X 軸而不重跑模擬 */
  deltasPct: Vec5;
  i2mA: number;
  isPass: boolean;
}

export interface LiveTrialSnapshot {
  trialIndex: number;
  rActual: Vec5;
  i1mA: number;
  i2mA: number;
  i3mA: number;
  isPass: boolean;
}

export interface SimulationSummary {
  trials: number;
  passCount: number;
  failCount: number;
  wilson: WilsonCI;
  meanmA: number;
  stdmA: number;
  minmA: number;
  p5mA: number;
  medianmA: number;
  p95mA: number;
  maxmA: number;
  histMin: number;
  histMax: number;
  bins: HistogramBin[];
  convergence: ConvergencePoint[];
  scatter: ScatterSample[];
  nonPositiveClampCount: number;
  elapsedMs: number;
  lastTrial: LiveTrialSnapshot | null;
}

export interface SweepYieldEntry {
  index: number;
  grades: Grades5;
  label: string;
  yieldPct: number;
  passCount: number;
  trials: number;
}

export interface EvaluatedComb extends SweepYieldEntry {
  bom: number;
  effTotal: number;
  isPareto: boolean;
  wilson: WilsonCI;
}

export interface EnvelopeSegment {
  fStart: number;
  fEnd: number;
  winnerIndex: number;
  winnerLabel: string;
}

export interface IndistinguishableBand {
  fStart: number;
  fEnd: number;
  top1Index: number;
  top2Index: number;
  top1Label: string;
  top2Label: string;
}

export interface EnvelopeAnalysis {
  segments: EnvelopeSegment[];
  indistinguishableBands: IndistinguishableBand[];
  fMin: number;
  fMax: number;
}

export interface CornerEntry {
  cornerIdx: number;
  signs: [number, number, number, number, number]; // -1 or +1
  rValues: Vec5;
  i2mA: number;
  isPass: boolean;
}

export interface CornerAnalysis {
  corners: CornerEntry[];
  minmA: number;
  maxmA: number;
  minCorner: CornerEntry;
  maxCorner: CornerEntry;
  allInsideSpec: boolean;
  isHardBoundedDist: boolean;
  isZeroDefectGuaranteed: boolean;
  marginLowmA: number;
  marginHighmA: number;
}
