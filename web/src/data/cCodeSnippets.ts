import baseline from '../data/baseline.json';

export const GITHUB_REPO_URL = 'https://github.com/taylortung/nchu-c-monte-carlo-resistor-yield';
export const GITHUB_C_BLOB = `${GITHUB_REPO_URL}/blob/${baseline.cSourceCommit}/mc_circuit_yield.c`;

export interface CCodePair {
  key: string;
  title: string;
  subtitle: string;
  cLines: string;
  cLineStart: number;
  cLineEnd: number;
  tsFile: string;
  tsLines: string;
}

export const C_CODE_PAIRS: Record<string, CCodePair> = {
  rng: {
    key: 'rng',
    title: '30-bit 雙 rand() 遮罩抽樣',
    subtitle: '突破 Windows MinGW 15-bit RAND_MAX (32,767) 上限，達 10^9 階均勻解析度',
    cLineStart: 218,
    cLineEnd: 223,
    cLines: `double rand_uniform_unit(void) {
    unsigned int hi = (unsigned int)rand() & 0x7FFFU;
    unsigned int lo = (unsigned int)rand() & 0x7FFFU;
    double r = (double)((hi << 15) | lo) / 1073741823.0; /* 2^30 - 1 */
    return 2.0 * r - 1.0;
}`,
    tsFile: 'web/src/engine/rng.ts',
    tsLines: `next15(): number {
  this.state = (Math.imul(this.state, 214013) + 2531011) >>> 0;
  return (this.state >>> 16) & 0x7fff;
}
nextUniformUnit(): number {
  const hi = this.next15();
  const lo = this.next15();
  const r = ((hi << 15) | lo) / 1073741823.0;
  return 2.0 * r - 1.0;
}`,
  },
  kvl: {
    key: 'kvl',
    title: '三網目 KVL 增廣矩陣與高斯消去法',
    subtitle: '3×3 對稱正定矩陣僅需 14 次乘除，1,295 萬次求解在原版 C 僅耗 0.92 秒',
    cLineStart: 163,
    cLineEnd: 202,
    cLines: `void build_kvl_matrix(const double R[NUM_RES], double V1, double V2,
                      double mat[MESH_N][MESH_N + 1]) {
    mat[0][0] = R[0] + R[1];  mat[0][1] = -R[1];             mat[0][2] = 0.0;         mat[0][3] = V1;
    mat[1][0] = -R[1];        mat[1][1] = R[1]+R[2]+R[3];    mat[1][2] = -R[3];       mat[1][3] = 0.0;
    mat[2][0] = 0.0;          mat[2][1] = -R[3];             mat[2][2] = R[3] + R[4]; mat[2][3] = -V2;
}`,
    tsFile: 'web/src/engine/kvl.ts',
    tsLines: `const m00 = R[0] + R[1], m01 = -R[1], m03 = v1;
let m10 = -R[1], m11 = R[1] + R[2] + R[3], m12 = -R[3], m13 = 0.0;
let m21 = -R[3], m22 = R[3] + R[4], m23 = -v2;
// 依序消去 k=0, k=1 後執行回代，與 C 浮點運算順序一致`,
  },
  pareto: {
    key: 'pareto',
    title: '3⁵ = 243 種公差組合三進位全窮舉與柏拉圖支配判定',
    subtitle: 'R1 為最低位（digit 0）至 R5（digit 4）；成本不大於且良率不低於即構成支配',
    cLineStart: 438,
    cLineEnd: 481,
    cLines: `for (comb = 0; comb < TOTAL_COMBS; comb++) {
    c = comb;
    for (k = 0; k < NUM_RES; k++) {
        res[comb].grade_idx[k] = c % 3;   /* 三進位拆解 */
        c /= 3;
    }
    ...
}
/* 柏拉圖支配判定 */
if (res[j].bom_cost <= res[i].bom_cost + COST_EPS &&
    res[j].yield_pct >= res[i].yield_pct &&
    (res[j].bom_cost < res[i].bom_cost - COST_EPS ||
     res[j].yield_pct > res[i].yield_pct)) {
    dominated = true;
}`,
    tsFile: 'web/src/engine/pareto.ts',
    tsLines: `export function indexToGrades(comb: number): Grades5 {
  const out: GradeIdx[] = [];
  let c = comb;
  for (let k = 0; k < 5; k++) {
    out.push((c % 3) as GradeIdx);
    c = Math.floor(c / 3);
  }
  return out as Grades5;
}`,
  },
};
