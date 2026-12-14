import { solveCircuitAmps, solveNominal } from './kvl';
import { MsvcrtRng } from './rng';
import { Z_95, wilsonInterval } from './stats';
import type {
  CircuitParams,
  DistributionMode,
  EnvelopeAnalysis,
  EnvelopeSegment,
  EvaluatedComb,
  GradeIdx,
  Grades5,
  IndistinguishableBand,
  SweepYieldEntry,
  Vec5,
} from './types';

export const TOTAL_COMBS = 243;
export const GRADE_TOL: readonly [number, number, number] = [10.0, 5.0, 1.0];
export const DEFAULT_GRADE_PRICE: readonly [number, number, number] = [0.3, 0.5, 1.5];
export const COST_EPS = 1e-9;

export function gradesToIndex(grades: readonly GradeIdx[]): number {
  let idx = 0;
  let mul = 1;
  for (let k = 0; k < 5; k++) {
    idx += grades[k] * mul;
    mul *= 3;
  }
  return idx;
}

export function indexToGrades(comb: number): Grades5 {
  const out: GradeIdx[] = [];
  let c = comb;
  for (let k = 0; k < 5; k++) {
    out.push((c % 3) as GradeIdx);
    c = Math.floor(c / 3);
  }
  return out as Grades5;
}

export function gradesToTol(grades: readonly GradeIdx[]): Vec5 {
  return [
    GRADE_TOL[grades[0]],
    GRADE_TOL[grades[1]],
    GRADE_TOL[grades[2]],
    GRADE_TOL[grades[3]],
    GRADE_TOL[grades[4]],
  ];
}

export function formatGradesLabel(grades: readonly GradeIdx[]): string {
  return grades.map((g) => (g === 0 ? '10' : g === 1 ? '5' : '1')).join('/');
}

export function bomOfGrades(
  grades: readonly GradeIdx[],
  unitPrices: readonly [number, number, number]
): number {
  let sum = 0;
  for (let k = 0; k < 5; k++) {
    sum += unitPrices[grades[k]];
  }
  return Math.round(sum * 1e6) / 1e6;
}

export interface ParetoEvaluation {
  entries: EvaluatedComb[];
  frontierIndices: number[];
  bestTotalIdx: number;
  bestThresholdIdx: number;
  best95Idx: number;
  best90Idx: number;
}

/**
 * 純代數即時重算 243 組合之 BOM、整板良品總成本、柏拉圖支配前緣與冠軍（耗時 < 0.5 ms）。
 * 整板良品總成本公式：EffCost = (F + BOM) / (Yield / 100)
 * 假設：F 為每片製造投入固定成本、不合格品直接報廢不重工（殘值 0）、良率與成本獨立。
 */
export function evaluateParetoCosts(
  yieldEntries: readonly SweepYieldEntry[],
  fixedCost: number,
  unitPrices: readonly [number, number, number],
  yieldThresholdPct: number = 95.0
): ParetoEvaluation {
  const entries: EvaluatedComb[] = yieldEntries.map((item) => {
    const bom = bomOfGrades(item.grades, unitPrices);
    const p = item.yieldPct / 100.0;
    const effTotal = p > 0 ? (fixedCost + bom) / p : 1e9;
    return {
      ...item,
      bom,
      effTotal,
      isPareto: false,
      wilson: wilsonInterval(item.passCount, item.trials),
    };
  });

  // 柏拉圖非支配判定（完全對齊 mc_circuit_yield.c）
  const frontierIndices: number[] = [];
  for (let i = 0; i < entries.length; i++) {
    let dominated = false;
    for (let j = 0; j < entries.length && !dominated; j++) {
      if (j === i) continue;
      if (
        entries[j].bom <= entries[i].bom + COST_EPS &&
        entries[j].yieldPct >= entries[i].yieldPct &&
        (entries[j].bom < entries[i].bom - COST_EPS ||
          entries[j].yieldPct > entries[i].yieldPct)
      ) {
        dominated = true;
      }
    }
    entries[i].isPareto = !dominated;
    if (!dominated) frontierIndices.push(i);
  }

  // 前緣依 BOM 由低至高排序
  frontierIndices.sort((a, b) => {
    const diff = entries[a].bom - entries[b].bom;
    if (Math.abs(diff) > COST_EPS) return diff;
    return entries[a].yieldPct - entries[b].yieldPct;
  });

  let bestTotalIdx = 0;
  let bestThresholdIdx = -1;
  let best95Idx = -1;
  let best90Idx = -1;

  const isBetterForThreshold = (cand: number, curr: number): boolean => {
    if (curr < 0) return true;
    if (entries[cand].bom < entries[curr].bom - COST_EPS) return true;
    if (
      Math.abs(entries[cand].bom - entries[curr].bom) < COST_EPS &&
      entries[cand].yieldPct > entries[curr].yieldPct
    ) {
      return true;
    }
    return false;
  };

  for (let i = 0; i < entries.length; i++) {
    if (entries[i].effTotal < entries[bestTotalIdx].effTotal) {
      bestTotalIdx = i;
    }
    if (entries[i].yieldPct >= yieldThresholdPct && isBetterForThreshold(i, bestThresholdIdx)) {
      bestThresholdIdx = i;
    }
    if (entries[i].yieldPct >= 95.0 && isBetterForThreshold(i, best95Idx)) {
      best95Idx = i;
    }
    if (entries[i].yieldPct >= 90.0 && isBetterForThreshold(i, best90Idx)) {
      best90Idx = i;
    }
  }

  return {
    entries,
    frontierIndices,
    bestTotalIdx,
    bestThresholdIdx,
    best95Idx,
    best90Idx,
  };
}

/**
 * 解析下包絡演算法：
 * EffCost_i(F) = (1 / p_i) * F + (BOM_i / p_i) 對固定成本 F 為直線。
 * 精確求出 F ∈ [fMin, fMax] 上每段最低成本冠軍與精確轉折點 F*，
 * 並透過 Delta Method（獨立二項變異數傳播）標示前兩名差距小於 1.96·SE 的「統計未定灰區」。
 */
export function computeAnalyticalEnvelope(
  yieldEntries: readonly SweepYieldEntry[],
  unitPrices: readonly [number, number, number],
  fMin: number = 0,
  fMax: number = 500,
  cornerGuaranteedIndices: ReadonlySet<number> = new Set()
): EnvelopeAnalysis {
  // 僅考慮有效良率 > 0 的候選直線（實務上只需柏拉圖前緣點即涵蓋全部下包絡候選）
  const lines = yieldEntries
    .map((item) => {
      const p = item.yieldPct / 100.0;
      if (p <= 0) return null;
      const bom = bomOfGrades(item.grades, unitPrices);
      const slope = 1.0 / p;
      const intercept = bom / p;
      // Delta Method 所需之 p 標準誤：若具理論零缺陷保證則 SE(p)=0，否則二項 SE（k=N 時以 Wilson 保守回退）
      let seP = 0;
      if (!cornerGuaranteedIndices.has(item.index)) {
        if (item.passCount >= item.trials) {
          const w = wilsonInterval(item.passCount, item.trials);
          seP = (w.highPct - w.lowPct) / 100.0 / (2.0 * Z_95);
        } else {
          seP = Math.sqrt((p * (1.0 - p)) / Math.max(1, item.trials));
        }
      }
      return {
        index: item.index,
        label: item.label,
        bom,
        p,
        slope,
        intercept,
        seP,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  if (lines.length === 0) {
    return { segments: [], indistinguishableBands: [], fMin, fMax };
  }

  // 先過濾為柏拉圖非支配集合，縮小交點計算規模（通常 10~25 條直線）
  const candidates = lines.filter((a) => {
    for (const b of lines) {
      if (b.index === a.index) continue;
      if (
        b.bom <= a.bom + COST_EPS &&
        b.p >= a.p &&
        (b.bom < a.bom - COST_EPS || b.p > a.p)
      ) {
        return false;
      }
    }
    return true;
  });

  // 蒐集所有落在 (fMin, fMax) 內的精確交點
  const cutPoints = [fMin, fMax];
  for (let i = 0; i < candidates.length; i++) {
    for (let j = i + 1; j < candidates.length; j++) {
      const dSlope = candidates[i].slope - candidates[j].slope;
      if (Math.abs(dSlope) < 1e-12) continue;
      const fCross = (candidates[j].intercept - candidates[i].intercept) / dSlope;
      if (fCross > fMin + 1e-6 && fCross < fMax - 1e-6) {
        cutPoints.push(fCross);
      }
    }
  }
  cutPoints.sort((a, b) => a - b);

  // 去重並建立解析冠軍區段
  const uniqueCuts: number[] = [cutPoints[0]];
  for (let i = 1; i < cutPoints.length; i++) {
    if (cutPoints[i] - uniqueCuts[uniqueCuts.length - 1] > 1e-5) {
      uniqueCuts.push(cutPoints[i]);
    }
  }

  const rawSegments: EnvelopeSegment[] = [];
  for (let i = 0; i < uniqueCuts.length - 1; i++) {
    const a = uniqueCuts[i];
    const b = uniqueCuts[i + 1];
    const mid = 0.5 * (a + b);
    let best = candidates[0];
    let bestCost = best.slope * mid + best.intercept;
    for (let k = 1; k < candidates.length; k++) {
      const c = candidates[k].slope * mid + candidates[k].intercept;
      if (c < bestCost) {
        bestCost = c;
        best = candidates[k];
      }
    }
    const prev = rawSegments[rawSegments.length - 1];
    if (prev && prev.winnerIndex === best.index) {
      prev.fEnd = b;
    } else {
      rawSegments.push({
        fStart: a,
        fEnd: b,
        winnerIndex: best.index,
        winnerLabel: best.label,
      });
    }
  }

  // Delta Method 計算統計無法區分灰區（沿 [fMin, fMax] 以細密 250 格精確檢驗前兩名）
  const steps = 250;
  const df = (fMax - fMin) / steps;
  const bands: IndistinguishableBand[] = [];
  let activeBand: IndistinguishableBand | null = null;

  for (let s = 0; s <= steps; s++) {
    const f = fMin + s * df;
    let first = candidates[0];
    let firstCost = first.slope * f + first.intercept;
    let second = candidates.length > 1 ? candidates[1] : candidates[0];
    let secondCost = second.slope * f + second.intercept;

    if (secondCost < firstCost) {
      const tmp = first;
      first = second;
      second = tmp;
      const tmpC = firstCost;
      firstCost = secondCost;
      secondCost = tmpC;
    }

    for (let k = 2; k < candidates.length; k++) {
      const c = candidates[k].slope * f + candidates[k].intercept;
      if (c < firstCost) {
        second = first;
        secondCost = firstCost;
        first = candidates[k];
        firstCost = c;
      } else if (c < secondCost) {
        second = candidates[k];
        secondCost = c;
      }
    }

    const se1 = ((f + first.bom) / (first.p * first.p)) * first.seP;
    const se2 = ((f + second.bom) / (second.p * second.p)) * second.seP;
    const seDiff = Math.sqrt(se1 * se1 + se2 * se2);
    const isTied =
      candidates.length > 1 &&
      seDiff > 0 &&
      secondCost - firstCost < Z_95 * seDiff;

    if (isTied) {
      if (!activeBand) {
        activeBand = {
          fStart: Math.max(fMin, f - 0.5 * df),
          fEnd: Math.min(fMax, f + 0.5 * df),
          top1Index: first.index,
          top2Index: second.index,
          top1Label: first.label,
          top2Label: second.label,
        };
      } else {
        activeBand.fEnd = Math.min(fMax, f + 0.5 * df);
      }
    } else if (activeBand) {
      bands.push(activeBand);
      activeBand = null;
    }
  }
  if (activeBand) bands.push(activeBand);

  return {
    segments: rawSegments,
    indistinguishableBands: bands,
    fMin,
    fMax,
  };
}

/**
 * 完整 243 組合三進位窮舉掃描（對齊 mc_circuit_yield.c Stage 1 順序）。
 * 支援協作取消與進度回報。
 */
export function runExhaustiveSweep(
  circuit: CircuitParams,
  distribution: DistributionMode,
  truncate: boolean,
  trialsPerComb: number,
  seed: number,
  onProgress?: (completedCombs: number, totalCombs: number) => void,
  shouldCancel?: () => boolean
): { entries: SweepYieldEntry[]; endRngState: number } | null {
  const nom = solveNominal(circuit);
  if (!nom.isValidSpec || nom.isSingular) return null;

  const rng = new MsvcrtRng(seed);
  const entries: SweepYieldEntry[] = new Array(TOTAL_COMBS);
  const rAct: [number, number, number, number, number] = [0, 0, 0, 0, 0];

  for (let comb = 0; comb < TOTAL_COMBS; comb++) {
    if (shouldCancel && shouldCancel()) return null;

    const grades = indexToGrades(comb);
    const tol = gradesToTol(grades);
    let passCount = 0;

    for (let t = 0; t < trialsPerComb; t++) {
      for (let k = 0; k < 5; k++) {
        const dPct = rng.sampleDeltaPct(tol[k], distribution, truncate);
        let rk = circuit.rNom[k] * (1.0 + dPct / 100.0);
        if (rk <= 0.0) rk = 1e-6;
        rAct[k] = rk;
      }
      const amps = solveCircuitAmps(rAct, circuit.v1, circuit.v2);
      if (amps) {
        const i2mA = amps[1] * 1000.0;
        if (i2mA >= nom.specLowmA && i2mA <= nom.specHighmA) {
          passCount++;
        }
      }
    }

    entries[comb] = {
      index: comb,
      grades,
      label: formatGradesLabel(grades),
      yieldPct: (100.0 * passCount) / trialsPerComb,
      passCount,
      trials: trialsPerComb,
    };

    if (onProgress && ((comb + 1) % 9 === 0 || comb === TOTAL_COMBS - 1)) {
      onProgress(comb + 1, TOTAL_COMBS);
    }
  }

  return { entries, endRngState: rng.getState() };
}
