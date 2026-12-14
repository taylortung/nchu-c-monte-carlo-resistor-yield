import type { DistributionMode } from './types';

export const FIXED_SEED = 202612;
const POW30_MINUS_1 = 1073741823.0; // 2^30 - 1
const POW30 = 1073741824.0;         // 2^30
const SQRT_3 = Math.sqrt(3.0);

/**
 * 1:1 精準重現 Windows Dev-C++ / MinGW MSVCRT 32-bit 線性同餘法 (LCG)。
 * state = (state * 214013 + 2531011) mod 2^32
 * rand() = (state >> 16) & 0x7FFF
 */
export class MsvcrtRng {
  private state: number;

  constructor(seed: number = FIXED_SEED) {
    this.state = seed >>> 0;
  }

  getState(): number {
    return this.state >>> 0;
  }

  setState(state: number): void {
    this.state = state >>> 0;
  }

  /** 回傳 15-bit 整數 [0, 32767]，與 Windows MSVCRT rand() 逐位相同 */
  next15(): number {
    this.state = (Math.imul(this.state, 214013) + 2531011) >>> 0;
    return (this.state >>> 16) & 0x7fff;
  }

  /** 對應 mc_circuit_yield.c 之 rand_uniform_unit()：30-bit 均勻分佈 [-1, 1] */
  nextUniformUnit(): number {
    const hi = this.next15();
    const lo = this.next15();
    const r = ((hi << 15) | lo) / POW30_MINUS_1;
    return 2.0 * r - 1.0;
  }

  /**
   * 無狀態 Box-Muller 標準常態分佈 N(0, 1)（網站延伸功能）：
   * - 不快取 sine 分量，確保分批／暫停／續跑結果完全不變
   * - 使用 (x + 0.5) / 2^30 單次映射至 (0, 1)，杜絕 log(0)
   */
  nextGaussianUnit(): number {
    const x1 = (this.next15() << 15) | this.next15();
    const x2 = (this.next15() << 15) | this.next15();
    const u1 = (x1 + 0.5) / POW30;
    const u2 = (x2 + 0.5) / POW30;
    return Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
  }

  /**
   * 依指定分佈回傳單顆電阻的相對偏移量（單位：%）。
   * - uniform: U[-tolPct, +tolPct]（對應原版 C 程式）
   * - gaussian_3sigma: N(0, (tolPct / 3)^2)
   * - gaussian_var_matched: N(0, (tolPct / sqrt(3))^2)（與均勻同變異數）
   * - truncate = true 時嚴格採用拒絕抽樣（Rejection Sampling），嚴禁 clamp 夾限
   */
  sampleDeltaPct(
    tolPct: number,
    distribution: DistributionMode,
    truncate: boolean
  ): number {
    if (distribution === 'uniform') {
      return tolPct * this.nextUniformUnit();
    }

    const sigmaPct =
      distribution === 'gaussian_3sigma' ? tolPct / 3.0 : tolPct / SQRT_3;

    if (!truncate) {
      return sigmaPct * this.nextGaussianUnit();
    }

    // 拒絕抽樣（Rejection Sampling）：超出 ±tolPct 即重抽，不堆積端點質量
    for (let attempt = 0; attempt < 128; attempt++) {
      const candidate = sigmaPct * this.nextGaussianUnit();
      if (Math.abs(candidate) <= tolPct) {
        return candidate;
      }
    }
    // 極端防禦退路（機率 < 10^-200）
    return 0.0;
  }
}
