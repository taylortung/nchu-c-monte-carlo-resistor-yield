import { describe, expect, it } from 'vitest';
import baseline from '../../data/baseline.json';
import { analyzeCorners } from '../corners';
import { DEFAULT_CIRCUIT, analyzeSensitivity, solveNominal } from '../kvl';
import { MonteCarloStepper, runSingleSimulation } from '../monteCarlo';
import {
  DEFAULT_GRADE_PRICE,
  computeAnalyticalEnvelope,
  evaluateParetoCosts,
  gradesToIndex,
  gradesToTol,
  runExhaustiveSweep,
} from '../pareto';
import { FIXED_SEED, MsvcrtRng } from '../rng';
import { ciOverlaps, wilsonInterval } from '../stats';
import type { Grades5, SweepYieldEntry } from '../types';
import {
  DEFAULT_FIXED_COST,
  DEFAULT_GRADES,
  DEFAULT_TRIALS,
  DEFAULT_YIELD_THRESHOLD,
  decodeSearchToState,
  encodeStateToSearch,
} from '../../state/urlSync';

describe('Tier 1 — 快速單元、邊界與不變性驗證', () => {
  it('MsvcrtRng 前 10 個 next15() 與 baseline 黃金向量逐位相等', () => {
    const rng = new MsvcrtRng(FIXED_SEED);
    const actual: number[] = [];
    for (let i = 0; i < 10; i++) {
      actual.push(rng.next15());
    }
    expect(actual).toEqual(baseline.first10Rand15);
  });

  it('標稱三網目電路與靈敏度排行對齊原版 C 程式', () => {
    const nom = solveNominal(DEFAULT_CIRCUIT);
    expect(nom.isSingular).toBe(false);
    expect(nom.isValidSpec).toBe(true);
    expect(nom.i1mA).toBeCloseTo(45.3678, 3);
    expect(nom.i2mA).toBeCloseTo(11.4441, 3);
    expect(nom.i3mA).toBeCloseTo(-13.1335, 3);
    expect(nom.specLowmA).toBeCloseTo(11.1008, 3);
    expect(nom.specHighmA).toBeCloseTo(11.7875, 3);

    const sens = analyzeSensitivity(DEFAULT_CIRCUIT, [5, 5, 5, 5, 5], 'uniform', false);
    const ranked = [...sens].sort((a, b) => b.equalTolVarSharePct - a.equalTolVarSharePct);
    expect(ranked.map((s) => s.name)).toEqual(['R3', 'R1', 'R2', 'R4', 'R5']);
    expect(ranked[0].equalTolVarSharePct).toBeCloseTo(44.17, 1);
    expect(ranked[1].equalTolVarSharePct).toBeCloseTo(30.31, 1);
    expect(ranked[2].equalTolVarSharePct).toBeCloseTo(16.84, 1);
  });

  it('Stage 2 四組起始 LCG 狀態可重現與原版 C 逐位一致之 pass_count 與統計量', () => {
    const stage2Configs: { name: string; grades: Grades5; expectedYieldPct: number }[] = [
      { name: 'All 1%', grades: [2, 2, 2, 2, 2], expectedYieldPct: 100.0 },
      { name: '1/1/1/5/5', grades: [2, 2, 2, 1, 1], expectedYieldPct: baseline.convergence[52].hybrid },
      { name: 'All 5%', grades: [1, 1, 1, 1, 1], expectedYieldPct: baseline.convergence[52].all5 },
      { name: 'All 10%', grades: [0, 0, 0, 0, 0], expectedYieldPct: baseline.convergence[52].all10 },
    ];

    stage2Configs.forEach((cfg, idx) => {
      const sim = runSingleSimulation({
        circuit: DEFAULT_CIRCUIT,
        tolPct: gradesToTol(cfg.grades),
        distribution: 'uniform',
        truncate: false,
        trials: baseline.deepTrials,
        seed: FIXED_SEED,
        initialRngState: baseline.stage2StartRngStates[idx],
      });
      const expectedPass = Math.round((cfg.expectedYieldPct / 100) * baseline.deepTrials);
      expect(sim.passCount).toBe(expectedPass);
      expect(Math.abs(sim.wilson.yieldPct - cfg.expectedYieldPct)).toBeLessThan(1e-4);
    });
  });

  it('分批不變性鐵律：瞬間完成 vs 多段動畫分批（1x/5x/暫停續跑）結果逐位完全相同', () => {
    const opts = {
      circuit: DEFAULT_CIRCUIT,
      tolPct: gradesToTol([2, 2, 2, 1, 1]),
      distribution: 'uniform' as const,
      truncate: false,
      trials: 20000,
      seed: 98765,
    };

    const instant = runSingleSimulation(opts);

    // 模擬不規則分批（10, 37, 211, 1500, 4000, ...）
    const stepper = new MonteCarloStepper(opts);
    const chunks = [10, 37, 211, 1500, 4000, 3333, 5000, 9999];
    for (const c of chunks) {
      if (!stepper.isDone()) stepper.step(c);
    }
    const batched = stepper.buildSnapshot(true);

    expect(batched.passCount).toBe(instant.passCount);
    expect(batched.meanmA).toBe(instant.meanmA);
    expect(batched.stdmA).toBe(instant.stdmA);
    expect(batched.minmA).toBe(instant.minmA);
    expect(batched.medianmA).toBe(instant.medianmA);
    expect(batched.maxmA).toBe(instant.maxmA);
    expect(batched.convergence).toEqual(instant.convergence);

    // 補測：拒絕抽樣截斷常態分佈之分批不變性（消耗亂數次數可變路徑）
    const gaussOpts = {
      ...opts,
      distribution: 'gaussian_var_matched' as const,
      truncate: true,
      trials: 5000,
    };
    const gaussInstant = runSingleSimulation(gaussOpts);
    const gaussStepper = new MonteCarloStepper(gaussOpts);
    for (const c of [7, 43, 300, 1111, 2000, 5000]) {
      if (!gaussStepper.isDone()) gaussStepper.step(c);
    }
    const gaussBatched = gaussStepper.buildSnapshot(true);
    expect(gaussBatched.passCount).toBe(gaussInstant.passCount);
    expect(gaussBatched.meanmA).toBe(gaussInstant.meanmA);
  });

  it('Wilson 95% CI 在 100% 全合格與 0% 全失敗時皆不塌陷且位於 [0, 100]', () => {
    const perfect = wilsonInterval(200000, 200000);
    expect(perfect.yieldPct).toBe(100);
    expect(perfect.highPct).toBe(100);
    expect(perfect.lowPct).toBeGreaterThan(99.997);
    expect(perfect.lowPct).toBeLessThan(100);

    const zero = wilsonInterval(0, 1000);
    expect(zero.lowPct).toBe(0);
    expect(zero.highPct).toBeGreaterThan(0);

    const hybrid = wilsonInterval(199660, 200000);
    expect(hybrid.lowPct).toBeCloseTo(99.811, 2);
    expect(hybrid.highPct).toBeCloseTo(99.847, 2);
    expect(ciOverlaps(hybrid, perfect)).toBe(false);
  });

  it('32 頂點解析單調性：1/1/1/1/5 在均勻/截斷常態下 100% 理論保證，未截斷常態自動取消保證', () => {
    const tol = gradesToTol([2, 2, 2, 2, 1]); // 1/1/1/1/5
    const uniformCorners = analyzeCorners(DEFAULT_CIRCUIT, tol, 'uniform', false);
    expect(uniformCorners.minmA).toBeCloseTo(11.1251, 3);
    expect(uniformCorners.maxmA).toBeCloseTo(11.7636, 3);
    expect(uniformCorners.allInsideSpec).toBe(true);
    expect(uniformCorners.isZeroDefectGuaranteed).toBe(true);

    const untruncatedGauss = analyzeCorners(DEFAULT_CIRCUIT, tol, 'gaussian_3sigma', false);
    expect(untruncatedGauss.allInsideSpec).toBe(true);
    expect(untruncatedGauss.isHardBoundedDist).toBe(false);
    expect(untruncatedGauss.isZeroDefectGuaranteed).toBe(false);

    const truncatedGauss = analyzeCorners(DEFAULT_CIRCUIT, tol, 'gaussian_3sigma', true);
    expect(truncatedGauss.isZeroDefectGuaranteed).toBe(true);
  });

  it('拒絕抽樣截斷常態絕不於 ±tol 邊界堆積點質量', () => {
    const rng = new MsvcrtRng(42);
    let exactBoundaryHits = 0;
    for (let i = 0; i < 20000; i++) {
      const d = rng.sampleDeltaPct(5.0, 'gaussian_var_matched', true);
      expect(Math.abs(d)).toBeLessThanOrEqual(5.0);
      if (Math.abs(Math.abs(d) - 5.0) < 1e-12) exactBoundaryHits++;
    }
    expect(exactBoundaryHits).toBe(0);
  });

  it('解析下包絡與 243 組合柏拉圖：F ∈ [20, 500] 冠軍為 1/1/1/5/5', () => {
    const sweepEntries: SweepYieldEntry[] = baseline.paretoAll.map((row) => ({
      index: row.index,
      grades: row.grades as Grades5,
      label: row.label,
      yieldPct: row.yieldPct,
      passCount: row.passCount,
      trials: baseline.sweepTrials,
    }));

    const evaluated = evaluateParetoCosts(sweepEntries, 20, DEFAULT_GRADE_PRICE, 95);
    expect(evaluated.frontierIndices).toEqual(baseline.paretoFrontIndices);
    expect(evaluated.entries[evaluated.bestTotalIdx].label).toBe('1/1/1/5/5');
    expect(evaluated.entries[evaluated.best95Idx].label).toBe('1/1/1/5/10');

    const guaranteed = new Set([gradesToIndex([2, 2, 2, 2, 1]), gradesToIndex([2, 2, 2, 2, 2])]);
    const env = computeAnalyticalEnvelope(sweepEntries, DEFAULT_GRADE_PRICE, 0, 500, guaranteed);
    const segAt20 = env.segments.find((s) => s.fStart <= 20 && s.fEnd >= 20);
    const segAt500 = env.segments.find((s) => s.fStart <= 500 && s.fEnd >= 500);
    expect(segAt20?.winnerLabel).toBe('1/1/1/5/5');
    expect(segAt500?.winnerLabel).toBe('1/1/1/5/5');
  });

  it('負電流與零電流邊界條件防護', () => {
    const negCircuit = { ...DEFAULT_CIRCUIT, v1: 0, v2: 12 };
    const negNom = solveNominal(negCircuit);
    expect(negNom.isValidSpec).toBe(true);
    expect(negNom.specLowmA).toBeLessThan(negNom.specHighmA);

    const zeroCircuit = { ...DEFAULT_CIRCUIT, v1: 0, v2: 0 };
    const zeroNom = solveNominal(zeroCircuit);
    expect(zeroNom.isValidSpec).toBe(false);
  });

  it('URL Query 編解碼往返與非法值防呆夾限', () => {
    const query = encodeStateToSearch({
      tab: 'pareto',
      grades: [2, 2, 2, 2, 1],
      circuit: { rNom: [120, 220, 330, 150, 100], v1: 15, v2: 5, specTolPct: 2.5 },
      distribution: 'gaussian_3sigma',
      truncate: true,
      trials: 50000,
      seed: 12345,
      fixedCost: 85,
      unitPrices: [0.3, 0.5, 1.5],
      yieldThresholdPct: 98,
      customUniformTolPct: null,
    });
    const decoded = decodeSearchToState(query);
    expect(decoded.tab).toBe('pareto');
    expect(decoded.grades).toEqual([2, 2, 2, 2, 1]);
    expect(decoded.distribution).toBe('gaussian_3sigma');
    expect(decoded.truncate).toBe(true);
    expect(decoded.trials).toBe(50000);
    expect(decoded.seed).toBe(12345);
    expect(decoded.fixedCost).toBe(85);
    expect(decoded.circuit?.rNom[0]).toBe(120);

    // 非法輸入夾限測試
    const bad = decodeSearchToState('?cfg=99999&F=99999&N=-50&seed=-1&tab=invalid');
    expect(bad.grades).toEqual(DEFAULT_GRADES);
    expect(bad.fixedCost).toBe(500);
    expect(bad.trials).toBe(100);
    expect(bad.tab).toBe('mc');

    // 預設狀態回傳空字串保持網址潔淨
    const empty = encodeStateToSearch({
      tab: 'mc',
      grades: DEFAULT_GRADES,
      circuit: DEFAULT_CIRCUIT,
      distribution: 'uniform',
      truncate: false,
      trials: DEFAULT_TRIALS,
      seed: FIXED_SEED,
      fixedCost: DEFAULT_FIXED_COST,
      unitPrices: [...DEFAULT_GRADE_PRICE] as [number, number, number],
      yieldThresholdPct: DEFAULT_YIELD_THRESHOLD,
      customUniformTolPct: null,
    });
    expect(empty).toBe('');
  });
});

const RUN_FULL_PARITY =
  (globalThis as { process?: { env?: Record<string, string | undefined> } }).process?.env
    ?.RUN_FULL_PARITY === '1';

describe.runIf(RUN_FULL_PARITY)(
  'Tier 2 — 完整 1,295 萬次 C 引擎逐位對齊測試',
  () => {
    it('Stage 1 全 243 組合 × 50,000 次 passCount 整數完全相等', () => {
      const res = runExhaustiveSweep(
        DEFAULT_CIRCUIT,
        'uniform',
        false,
        baseline.sweepTrials,
        FIXED_SEED
      );
      expect(res).not.toBeNull();
      if (!res) return;

      expect(res.endRngState).toBe(baseline.stage2StartRngStates[0]);
      for (let i = 0; i < 243; i++) {
        expect(res.entries[i].passCount).toBe(baseline.paretoAll[i].passCount);
      }
    }, 30000);
  }
);
