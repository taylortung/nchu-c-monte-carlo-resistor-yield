import type {
  CircuitParams,
  DistributionMode,
  NominalSolution,
  SensitivityItem,
  Vec5,
} from './types';

export const PIVOT_EPS = 1e-12;
export const DEFAULT_CIRCUIT: CircuitParams = {
  rNom: [100, 220, 330, 150, 100],
  v1: 12.0,
  v2: 5.0,
  specTolPct: 3.0,
};

/**
 * 1:1 對應 mc_circuit_yield.c 的 build_kvl_matrix + eliminate + back_substitute。
 * 回傳 [i1, i2, i3] (單位：安培 A)，若矩陣奇異回傳 null。
 */
export function solveCircuitAmps(
  R: readonly number[],
  v1: number,
  v2: number
): [number, number, number] | null {
  // 3×4 增廣矩陣（與 C 程式逐行同順序、同運算次序以保持 IEEE-754 一致性）
  const m00 = R[0] + R[1];
  const m01 = -R[1];
  const m02 = 0.0;
  const m03 = v1;

  let m10 = -R[1];
  let m11 = R[1] + R[2] + R[3];
  let m12 = -R[3];
  let m13 = 0.0;

  let m20 = 0.0;
  let m21 = -R[3];
  let m22 = R[3] + R[4];
  let m23 = -v2;

  // k = 0 消去
  if (Math.abs(m00) < PIVOT_EPS) return null;
  const f10 = m10 / m00;
  m10 -= f10 * m00;
  m11 -= f10 * m01;
  m12 -= f10 * m02;
  m13 -= f10 * m03;

  const f20 = m20 / m00;
  m20 -= f20 * m00;
  m21 -= f20 * m01;
  m22 -= f20 * m02;
  m23 -= f20 * m03;

  // k = 1 消去
  if (Math.abs(m11) < PIVOT_EPS) return null;
  const f21 = m21 / m11;
  m21 -= f21 * m11;
  m22 -= f21 * m12;
  m23 -= f21 * m13;

  if (Math.abs(m22) < PIVOT_EPS) return null;

  // 回代
  const i3 = m23 / m22;
  const i2 = (m13 - m12 * i3) / m11;
  const i1 = (m03 - m01 * i2 - m02 * i3) / m00;
  return [i1, i2, i3];
}

export function solveNominal(circuit: CircuitParams): NominalSolution {
  const amps = solveCircuitAmps(circuit.rNom, circuit.v1, circuit.v2);
  if (!amps) {
    return {
      i1mA: 0,
      i2mA: 0,
      i3mA: 0,
      specLowmA: 0,
      specHighmA: 0,
      isValidSpec: false,
      isSingular: true,
    };
  }
  const i1mA = amps[0] * 1000.0;
  const i2mA = amps[1] * 1000.0;
  const i3mA = amps[2] * 1000.0;
  const isValidSpec = Math.abs(i2mA) >= 1e-6;
  let specLowmA = i2mA * (1.0 - circuit.specTolPct / 100.0);
  let specHighmA = i2mA * (1.0 + circuit.specTolPct / 100.0);
  if (specLowmA > specHighmA) {
    const tmp = specLowmA;
    specLowmA = specHighmA;
    specHighmA = tmp;
  }
  return {
    i1mA,
    i2mA,
    i3mA,
    specLowmA,
    specHighmA,
    isValidSpec,
    isSingular: false,
  };
}

/**
 * 動態計算 5 顆電阻之線性化靈敏度與變異數貢獻佔比（絕不寫死預設常數）。
 * 同時輸出：
 *  - equalTolVarSharePct：等公差結構敏感度（對應 mc_circuit_yield.c 各電阻 +1% 定義）
 *  - weightedVarSharePct：納入當前各電阻公差與分佈變異數之實際線性化佔比
 */
export function analyzeSensitivity(
  circuit: CircuitParams,
  tolPct: Vec5,
  distribution: DistributionMode,
  truncate: boolean
): SensitivityItem[] {
  const nom = solveNominal(circuit);
  const items: SensitivityItem[] = [];
  if (!nom.isValidSpec || nom.isSingular) {
    return [0, 1, 2, 3, 4].map((k) => ({
      resistorIdx: k,
      name: `R${k + 1}`,
      rNom: circuit.rNom[k],
      sensPctPer1Pct: 0,
      equalTolVarSharePct: 0,
      weightedVarSharePct: 0,
    }));
  }

  // 分佈變異數縮放係數（相對於 tol^2）
  let varFactor = 1.0 / 3.0; // uniform
  if (distribution === 'gaussian_3sigma') {
    varFactor = truncate ? (0.9866 * 0.9866) / 9.0 : 1.0 / 9.0;
  } else if (distribution === 'gaussian_var_matched') {
    // 截斷於 ±sqrt(3) sigma 之理論變異數比例 ≈ 0.2212 * tol^2
    varFactor = truncate ? 0.2212 : 1.0 / 3.0;
  }

  const sensArr: number[] = [];
  let sumS2 = 0.0;
  let sumWeighted = 0.0;

  for (let k = 0; k < 5; k++) {
    const rTest = [...circuit.rNom];
    rTest[k] *= 1.01;
    const amps = solveCircuitAmps(rTest, circuit.v1, circuit.v2);
    const s = amps
      ? ((amps[1] * 1000.0 - nom.i2mA) / nom.i2mA) * 100.0
      : 0.0;
    sensArr.push(s);
    sumS2 += s * s;
    sumWeighted += s * s * tolPct[k] * tolPct[k] * varFactor;
  }

  for (let k = 0; k < 5; k++) {
    const s = sensArr[k];
    const equalShare = sumS2 > 0 ? ((s * s) / sumS2) * 100.0 : 0;
    const wVal = s * s * tolPct[k] * tolPct[k] * varFactor;
    const weightedShare = sumWeighted > 0 ? (wVal / sumWeighted) * 100.0 : 0;
    items.push({
      resistorIdx: k,
      name: `R${k + 1}`,
      rNom: circuit.rNom[k],
      sensPctPer1Pct: s,
      equalTolVarSharePct: equalShare,
      weightedVarSharePct: weightedShare,
    });
  }

  return items;
}
