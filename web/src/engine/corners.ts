import { solveCircuitAmps, solveNominal } from './kvl';
import type {
  CircuitParams,
  CornerAnalysis,
  CornerEntry,
  DistributionMode,
  Vec5,
} from './types';

/**
 * 精確求解 2^5 = 32 個公差盒端點（Worst-Case Corners）。
 * 解析單調性定理：
 *   線性電阻網路 KVL 矩陣對單一電阻 R_k 為正定秩 1 仿射更新，
 *   故固定其餘四顆電阻時 i2(R_k) = (a R_k + b)/(c R_k + d)，
 *   導數 (ad - bc)/(c R_k + d)^2 符號恆定，逐維推向端點必得全域極值於 32 頂點之一。
 * 注意：僅於硬邊界分佈（均勻或拒絕抽樣截斷常態）才構成 100% 理論零缺陷保證。
 */
export function analyzeCorners(
  circuit: CircuitParams,
  tolPct: Vec5,
  distribution: DistributionMode,
  truncate: boolean
): CornerAnalysis {
  const nom = solveNominal(circuit);
  const corners: CornerEntry[] = [];

  for (let mask = 0; mask < 32; mask++) {
    const signs: [number, number, number, number, number] = [
      (mask & 1) !== 0 ? 1 : -1,
      (mask & 2) !== 0 ? 1 : -1,
      (mask & 4) !== 0 ? 1 : -1,
      (mask & 8) !== 0 ? 1 : -1,
      (mask & 16) !== 0 ? 1 : -1,
    ];
    const rValues: Vec5 = [
      Math.max(1e-6, circuit.rNom[0] * (1.0 + (signs[0] * tolPct[0]) / 100.0)),
      Math.max(1e-6, circuit.rNom[1] * (1.0 + (signs[1] * tolPct[1]) / 100.0)),
      Math.max(1e-6, circuit.rNom[2] * (1.0 + (signs[2] * tolPct[2]) / 100.0)),
      Math.max(1e-6, circuit.rNom[3] * (1.0 + (signs[3] * tolPct[3]) / 100.0)),
      Math.max(1e-6, circuit.rNom[4] * (1.0 + (signs[4] * tolPct[4]) / 100.0)),
    ];
    const amps = solveCircuitAmps(rValues, circuit.v1, circuit.v2);
    const i2mA = amps ? amps[1] * 1000.0 : NaN;
    const isPass =
      nom.isValidSpec && i2mA >= nom.specLowmA && i2mA <= nom.specHighmA;
    corners.push({
      cornerIdx: mask,
      signs,
      rValues,
      i2mA,
      isPass,
    });
  }

  let minCorner = corners[0];
  let maxCorner = corners[0];
  for (let i = 1; i < corners.length; i++) {
    if (corners[i].i2mA < minCorner.i2mA) minCorner = corners[i];
    if (corners[i].i2mA > maxCorner.i2mA) maxCorner = corners[i];
  }

  const allInsideSpec =
    nom.isValidSpec &&
    minCorner.i2mA >= nom.specLowmA &&
    maxCorner.i2mA <= nom.specHighmA;
  const isHardBoundedDist = distribution === 'uniform' || truncate;

  return {
    corners,
    minmA: minCorner.i2mA,
    maxmA: maxCorner.i2mA,
    minCorner,
    maxCorner,
    allInsideSpec,
    isHardBoundedDist,
    isZeroDefectGuaranteed: allInsideSpec && isHardBoundedDist,
    marginLowmA: minCorner.i2mA - nom.specLowmA,
    marginHighmA: nom.specHighmA - maxCorner.i2mA,
  };
}
