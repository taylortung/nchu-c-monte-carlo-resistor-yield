/*
 * ============================================================================
 * File Name   : mc_circuit_yield.c
 * Purpose     : 電阻公差之三網目電路蒙地卡羅良率分析與成本最佳化
 *               Monte Carlo Yield Analysis and Cost-Yield Pareto Optimization
 *               of a Three-Mesh Circuit with Resistor Tolerances
 * Course      : 國立中興大學 計算機程式 期末專題 (2026 Fall)
 * Author      : taylortung (NCHU EECS)
 * Date written: 2026-12-13
 * Version     : 2.2
 * Environment : Dev-C++ (MinGW GCC, 相容 gnu89/C99/C11) + Gnuplot
 *
 * 程式流程：
 *   1. 標稱電路 KVL 求解與 5 顆電阻靈敏度分析
 *   2. Stage 1：5 顆電阻 x 3 種公差 = 243 種組合全窮舉 (每組 N = 50,000)
 *      計算 BOM 成本、良率、整板良品成本，篩選柏拉圖最佳前緣
 *   3. Stage 2：全 +/-1%、最佳混合、全 +/-5%、全 +/-10% 四組深度比較
 *      (每組 N = 200,000，快速排序萃取分位數)
 *   4. 輸出 14 份 .dat 數據與 4 份 Gnuplot 腳本
 * ============================================================================
 */

#include <stdio.h>
#include <stdlib.h>
#include <time.h>
#include <math.h>
#include <stdbool.h>
#include <stddef.h>

#define MESH_N           3
#define NUM_RES          5
#define NUM_GRADES       3
#define TOTAL_COMBS      243       /* 3^5 種公差組合 */
#define MAX_TRIALS       200000
#define DEEP_TRIALS      200000    /* Stage 2 每組模擬次數 */
#define SWEEP_TRIALS     50000     /* Stage 1 每組模擬次數 */
#define SCATTER_MAX_PTS  3000      /* 散佈圖代表點數 */
#define HIST_BINS        120
#define HIST_HALF_SPAN   0.23      /* 基準直方圖範圍：標稱值 +/-23% (涵蓋 20 萬次實測樣本；極端超界樣本夾入邊緣 bin) */
#define PIVOT_EPS        1e-12
#define COST_EPS         1e-9
#define FIXED_SEED       202612U
#define SPEC_TOL_PCT     3.0       /* 負載電流 i2 規格：+/-3% */
#define BOARD_FIXED_COST 20.0      /* 整片電路板固定成本 (PCB + 焊接 + 測試, NT$) */

/* 收斂曲線對數間隔檢查點 (N = 10 .. 200,000，共 53 點) */
#define NUM_CONV_POINTS  53
static const int CONV_POINTS[NUM_CONV_POINTS] = {
    10, 12, 15, 18, 22, 27, 33, 40, 50, 60, 75, 90,
    100, 120, 150, 180, 220, 270, 330, 400, 500, 600, 750, 900,
    1000, 1200, 1500, 1800, 2200, 2700, 3300, 4000, 5000, 6000, 7500, 9000,
    10000, 12000, 15000, 18000, 22000, 27000, 33000, 40000, 50000, 60000, 75000, 90000,
    100000, 120000, 150000, 175000, 200000
};

/* 公差等級：0 = +/-10%, 1 = +/-5%, 2 = +/-1% */
static const double GRADE_TOL[NUM_GRADES]   = {10.0, 5.0, 1.0};
static const double GRADE_PRICE[NUM_GRADES] = {0.3, 0.5, 1.5};   /* NT$ / 顆 */

/* 電路標稱參數與規格 */
typedef struct {
    double R_nom[NUM_RES];
    double V1, V2;
    double spec_tol_pct;
    double nom_i1_mA, nom_i2_mA, nom_i3_mA;
    double spec_low_mA, spec_high_mA;
} CircuitParams;

/* 單一組合 (243 窮舉) 結果 */
typedef struct {
    int grade_idx[NUM_RES];
    double bom_cost;          /* 5 顆電阻總料錢 (NT$) */
    double yield_pct;         /* 良率 (%) */
    double eff_total_cost;    /* 整板良品成本 = (固定成本 + BOM) / Yield */
    bool is_pareto;
} CombResult;

/* 深度比較 (Stage 2) 結果 */
typedef struct {
    char label[40];
    int trials, pass_count;
    double yield_pct, bom_cost, eff_total_cost;
    double mean_mA, std_mA;
    double min_mA, p5_mA, median_mA, p95_mA, max_mA;
    double max_hist_pct;
} GradeResult;

/* ======================== 函式原型 ======================== */
void build_kvl_matrix(const double R[NUM_RES], double V1, double V2,
                      double mat[MESH_N][MESH_N + 1]);
int  eliminate(double mat[MESH_N][MESH_N + 1], int n);
void back_substitute(double mat[MESH_N][MESH_N + 1], int n, double sol[MESH_N]);
int  solve_circuit(const double R[NUM_RES], double V1, double V2, double currents_A[MESH_N]);

double rand_uniform_unit(void);
double simulate_one_trial(const CircuitParams *cfg, const double tol[NUM_RES],
                          double *delta_R3_pct);
void   swap_double(double *a, double *b);
void   quicksort_double(double * const arr, int low, int high);
void   compute_stats(const double data[], size_t n, double *mean_out, double *std_out);
double get_percentile(const double sorted[], size_t n, double p);

void   init_default_circuit(CircuitParams *cfg);
void   analyze_sensitivity(const CircuitParams *cfg);
double bom_of(const int g[NUM_RES]);
void   fill_tol(const int g[NUM_RES], double tol[NUM_RES]);
void   build_config_label(const int g[NUM_RES], char out[]);
void   print_config(FILE *fp, const int g[NUM_RES]);

int  run_exhaustive_sweep(const CircuitParams *cfg, CombResult res[], int trials,
                          int *best95_out, int *best90_out);
void write_pareto_files(const CombResult res[], int best_total, int best95);

GradeResult run_grade_simulation(const CircuitParams *cfg, const char *label,
                                 const double tol[NUM_RES], int trials,
                                 const char *hist_filename, bool save_scatter,
                                 double conv_yield[], int *conv_count_out);

void write_two_line_file(const char *filename, double x1, double x2,
                         double ya, double yb, bool vertical);
void write_convergence_file(const char *filename, double conv[][NUM_CONV_POINTS],
                            int count);
void write_gnuplot_scripts(const CircuitParams *cfg, double y_hist_max,
                           const char *hybrid_label, bool has_best95);

void print_circuit_summary(const CircuitParams *cfg);
void print_grade_table(const GradeResult results[], int count);
void run_standard_analysis(bool use_time_seed);
void run_custom_simulation(void);

/* ======================== 主程式 ======================== */
int main(void) {
    int choice = 0;

    printf("==================================================================\n");
    printf("   Three-Mesh Circuit Monte Carlo Yield & Cost Optimizer\n");
    printf("   NCHU Computer Programming Final Project - taylortung\n");
    printf("==================================================================\n");
    printf("  [1] Full Analysis: 243-Combination Sweep + Deep Comparison (Fixed Seed)\n");
    printf("  [2] Full Analysis (Random Time Seed)\n");
    printf("  [3] Custom Circuit & Tolerance Simulation\n");
    printf("  [0] Exit\n");
    printf("------------------------------------------------------------------\n");
    printf("Please select mode (0-3): ");

    if (scanf("%d", &choice) != 1) {
        fprintf(stderr, "Input error: invalid menu choice.\n");
        return 1;
    }

    switch (choice) {
        case 1: run_standard_analysis(false); break;
        case 2: run_standard_analysis(true);  break;
        case 3: run_custom_simulation();      break;
        case 0: printf("Program terminated by user.\n"); break;
        default: printf("Invalid option (%d).\n", choice); break;
    }
    return 0;
}

/* ======================== KVL 電路求解 ======================== */

void build_kvl_matrix(const double R[NUM_RES], double V1, double V2,
                      double mat[MESH_N][MESH_N + 1]) {
    /* Mesh 1: (R1 + R2) i1 - R2 i2 = V1 */
    mat[0][0] = R[0] + R[1];  mat[0][1] = -R[1];             mat[0][2] = 0.0;           mat[0][3] = V1;
    /* Mesh 2: -R2 i1 + (R2 + R3 + R4) i2 - R4 i3 = 0 */
    mat[1][0] = -R[1];        mat[1][1] = R[1] + R[2] + R[3]; mat[1][2] = -R[3];         mat[1][3] = 0.0;
    /* Mesh 3: -R4 i2 + (R4 + R5) i3 = -V2 */
    mat[2][0] = 0.0;          mat[2][1] = -R[3];             mat[2][2] = R[3] + R[4];   mat[2][3] = -V2;
}

int eliminate(double mat[MESH_N][MESH_N + 1], int n) {
    int i, j, k;
    double factor;

    for (k = 0; k < n - 1; k++) {
        if (fabs(mat[k][k]) < PIVOT_EPS) {
            return 0;
        }
        for (i = k + 1; i < n; i++) {
            factor = mat[i][k] / mat[k][k];
            for (j = k; j <= n; j++) {
                mat[i][j] -= factor * mat[k][j];
            }
        }
    }
    return (fabs(mat[n - 1][n - 1]) >= PIVOT_EPS);
}

void back_substitute(double mat[MESH_N][MESH_N + 1], int n, double sol[MESH_N]) {
    int i, j;
    double sum;

    for (i = n - 1; i >= 0; i--) {
        sum = mat[i][n];
        for (j = i + 1; j < n; j++) {
            sum -= mat[i][j] * sol[j];
        }
        sol[i] = sum / mat[i][i];
    }
}

int solve_circuit(const double R[NUM_RES], double V1, double V2, double currents_A[MESH_N]) {
    double mat[MESH_N][MESH_N + 1];

    build_kvl_matrix(R, V1, V2, mat);
    if (!eliminate(mat, MESH_N)) {
        return 0;
    }
    back_substitute(mat, MESH_N, currents_A);
    return 1;
}

/* ======================== 亂數、排序與統計 ======================== */

/* 兩次 rand() 遮罩組合成 30-bit 均勻亂數 (突破 15-bit RAND_MAX 上限)，回傳 [-1.0, 1.0] */
double rand_uniform_unit(void) {
    unsigned int hi = (unsigned int)rand() & 0x7FFFU;
    unsigned int lo = (unsigned int)rand() & 0x7FFFU;
    double r = (double)((hi << 15) | lo) / 1073741823.0; /* 2^30 - 1 */
    return 2.0 * r - 1.0;
}

/* 執行一次隨機試驗，回傳負載電流 i2 (mA)；註：cfg->member 等同 (*cfg).member */
double simulate_one_trial(const CircuitParams *cfg, const double tol[NUM_RES],
                          double *delta_R3_pct) {
    double R_actual[NUM_RES];
    double currents_A[MESH_N];
    double u;
    int k;

    for (k = 0; k < NUM_RES; k++) {
        u = rand_uniform_unit();
        R_actual[k] = cfg->R_nom[k] * (1.0 + tol[k] / 100.0 * u);
        if (k == 2 && delta_R3_pct != NULL) {
            *delta_R3_pct = tol[k] * u;
        }
    }
    if (!solve_circuit(R_actual, cfg->V1, cfg->V2, currents_A)) {
        fprintf(stderr, "Numerical error: singular matrix.\n");
        exit(1);
    }
    return currents_A[1] * 1000.0;
}

void swap_double(double *a, double *b) {
    double temp = *a;
    *a = *b;
    *b = temp;
}

/* 快速排序 (中間值為基準，遞迴分區) */
void quicksort_double(double * const arr, int low, int high) {
    int i, j;
    double pivot;

    if (low >= high) {
        return;
    }
    i = low;
    j = high;
    pivot = arr[low + (high - low) / 2];

    while (i <= j) {
        while (arr[i] < pivot) i++;
        while (arr[j] > pivot) j--;
        if (i <= j) {
            swap_double(&arr[i], &arr[j]);
            i++;
            j--;
        }
    }
    if (low < j)  quicksort_double(arr, low, j);
    if (i < high) quicksort_double(arr, i, high);
}

void compute_stats(const double data[], size_t n, double *mean_out, double *std_out) {
    size_t i;
    double sum = 0.0, sq_diff_sum = 0.0, mean, diff;

    if (n == 0) {
        *mean_out = 0.0;
        *std_out = 0.0;
        return;
    }
    for (i = 0; i < n; i++) {
        sum += data[i];
    }
    mean = sum / (double)n;
    *mean_out = mean;
    if (n < 2) {
        *std_out = 0.0;
        return;
    }
    for (i = 0; i < n; i++) {
        diff = data[i] - mean;
        sq_diff_sum += diff * diff;
    }
    *std_out = sqrt(sq_diff_sum / (double)(n - 1));
}

double get_percentile(const double sorted[], size_t n, double p) {
    double pos, frac;
    size_t idx;

    if (n == 0) return 0.0;
    if (n == 1 || p <= 0.0) return sorted[0];
    if (p >= 1.0) return sorted[n - 1];
    pos = p * (double)(n - 1);
    idx = (size_t)pos;
    frac = pos - (double)idx;
    if (idx + 1 >= n) return sorted[n - 1];
    return sorted[idx] + frac * (sorted[idx + 1] - sorted[idx]);
}

/* ======================== 電路初始化與靈敏度 ======================== */

void init_default_circuit(CircuitParams *cfg) {
    double currents_A[MESH_N];

    cfg->R_nom[0] = 100.0;
    cfg->R_nom[1] = 220.0;
    cfg->R_nom[2] = 330.0;
    cfg->R_nom[3] = 150.0;
    cfg->R_nom[4] = 100.0;
    cfg->V1 = 12.0;
    cfg->V2 = 5.0;
    cfg->spec_tol_pct = SPEC_TOL_PCT;

    if (!solve_circuit(cfg->R_nom, cfg->V1, cfg->V2, currents_A)) {
        fprintf(stderr, "Error: nominal circuit matrix is singular.\n");
        exit(1);
    }
    cfg->nom_i1_mA = currents_A[0] * 1000.0;
    cfg->nom_i2_mA = currents_A[1] * 1000.0;
    cfg->nom_i3_mA = currents_A[2] * 1000.0;
    cfg->spec_low_mA  = cfg->nom_i2_mA * (1.0 - cfg->spec_tol_pct / 100.0);
    cfg->spec_high_mA = cfg->nom_i2_mA * (1.0 + cfg->spec_tol_pct / 100.0);
}

/* 每顆電阻單獨 +1%，觀察 i2 的相對變化、變異數貢獻佔比並排名 */
void analyze_sensitivity(const CircuitParams *cfg) {
    double R[NUM_RES], currents_A[MESH_N], sens[NUM_RES];
    double sum_s2 = 0.0, var_share;
    int order[NUM_RES];
    int k, m, best, tmp;

    if (fabs(cfg->nom_i2_mA) < PIVOT_EPS) {
        fprintf(stderr, "Warning: nominal i2 is zero; cannot compute sensitivity.\n");
        return;
    }

    for (k = 0; k < NUM_RES; k++) {
        for (m = 0; m < NUM_RES; m++) {
            R[m] = cfg->R_nom[m];
        }
        R[k] *= 1.01;
        if (!solve_circuit(R, cfg->V1, cfg->V2, currents_A)) {
            fprintf(stderr, "Error: singular matrix during sensitivity analysis.\n");
            return;
        }
        sens[k] = (currents_A[1] * 1000.0 - cfg->nom_i2_mA) / cfg->nom_i2_mA * 100.0;
        sum_s2 += sens[k] * sens[k];
        order[k] = k;
    }
    /* 依 |靈敏度| 由大到小排序 (選擇排序) */
    for (k = 0; k < NUM_RES - 1; k++) {
        best = k;
        for (m = k + 1; m < NUM_RES; m++) {
            if (fabs(sens[order[m]]) > fabs(sens[order[best]])) {
                best = m;
            }
        }
        tmp = order[k]; order[k] = order[best]; order[best] = tmp;
    }

    printf("\n[Sensitivity Analysis] Each resistor +1%% -> change of i2 & variance share\n");
    for (k = 0; k < NUM_RES; k++) {
        var_share = (sum_s2 > 0.0) ? (sens[order[k]] * sens[order[k]] / sum_s2 * 100.0) : 0.0;
        printf("  Rank %d : R%d (%.0f Ohm)  ->  %+.4f %%  (Var Share: %5.2f %%)\n",
               k + 1, order[k] + 1, cfg->R_nom[order[k]], sens[order[k]], var_share);
    }
}

double bom_of(const int g[NUM_RES]) {
    double sum = 0.0;
    int k;
    for (k = 0; k < NUM_RES; k++) {
        sum += GRADE_PRICE[g[k]];
    }
    return sum;
}

void fill_tol(const int g[NUM_RES], double tol[NUM_RES]) {
    int k;
    for (k = 0; k < NUM_RES; k++) {
        tol[k] = GRADE_TOL[g[k]];
    }
}

/* 產生組合標籤，例如 "10/5/1/5/10" (R1..R5 公差 %) */
void build_config_label(const int g[NUM_RES], char out[]) {
    int k, pos = 0;
    for (k = 0; k < NUM_RES; k++) {
        if (k > 0) out[pos++] = '/';
        if (g[k] == 0) {
            out[pos++] = '1';
            out[pos++] = '0';
        } else if (g[k] == 1) {
            out[pos++] = '5';
        } else {
            out[pos++] = '1';
        }
    }
    out[pos] = '\0';
}

void print_config(FILE *fp, const int g[NUM_RES]) {
    char label[24];
    build_config_label(g, label);
    fprintf(fp, "%s", label);
}

/* ======================== Stage 1：243 組合全窮舉 ======================== */

/* 回傳「整板良品成本最低」組合編號 */
int run_exhaustive_sweep(const CircuitParams *cfg, CombResult res[], int trials,
                         int *best95_out, int *best90_out) {
    double tol[NUM_RES];
    int comb, c, k, t, i, j, pass;
    int best_total = 0, best95 = -1, best90 = -1;
    bool dominated;
    double i2_mA;

    printf("\n[Stage 1] Exhaustive sweep: 243 combinations x %d trials\n", trials);

    for (comb = 0; comb < TOTAL_COMBS; comb++) {
        c = comb;
        for (k = 0; k < NUM_RES; k++) {
            res[comb].grade_idx[k] = c % 3;   /* 三進位拆解 */
            c /= 3;
        }
        fill_tol(res[comb].grade_idx, tol);
        res[comb].bom_cost = bom_of(res[comb].grade_idx);

        pass = 0;
        for (t = 0; t < trials; t++) {
            i2_mA = simulate_one_trial(cfg, tol, NULL);
            if (i2_mA >= cfg->spec_low_mA && i2_mA <= cfg->spec_high_mA) {
                pass++;
            }
        }
        res[comb].yield_pct = 100.0 * (double)pass / (double)trials;
        if (pass > 0) {
            res[comb].eff_total_cost = (BOARD_FIXED_COST + res[comb].bom_cost)
                                       / (res[comb].yield_pct / 100.0);
        } else {
            res[comb].eff_total_cost = 1e9;
        }

        if ((comb + 1) % 27 == 0) {
            printf("  Progress: %3d / %d combinations (%3.0f%%)\n",
                   comb + 1, TOTAL_COMBS, 100.0 * (comb + 1) / TOTAL_COMBS);
        }
    }

    /* 柏拉圖支配判定：成本不高於且良率不低於 (至少一項嚴格更好) */
    for (i = 0; i < TOTAL_COMBS; i++) {
        dominated = false;
        for (j = 0; j < TOTAL_COMBS && !dominated; j++) {
            if (j == i) continue;
            if (res[j].bom_cost <= res[i].bom_cost + COST_EPS &&
                res[j].yield_pct >= res[i].yield_pct &&
                (res[j].bom_cost < res[i].bom_cost - COST_EPS ||
                 res[j].yield_pct > res[i].yield_pct)) {
                dominated = true;
            }
        }
        res[i].is_pareto = !dominated;
    }

    /* 雙標準冠軍 */
    for (i = 0; i < TOTAL_COMBS; i++) {
        if (res[i].eff_total_cost < res[best_total].eff_total_cost) {
            best_total = i;
        }
        if (res[i].yield_pct >= 95.0 &&
            (best95 < 0 || res[i].bom_cost < res[best95].bom_cost - COST_EPS ||
             (fabs(res[i].bom_cost - res[best95].bom_cost) < COST_EPS &&
              res[i].yield_pct > res[best95].yield_pct))) {
            best95 = i;
        }
        if (res[i].yield_pct >= 90.0 &&
            (best90 < 0 || res[i].bom_cost < res[best90].bom_cost - COST_EPS ||
             (fabs(res[i].bom_cost - res[best90].bom_cost) < COST_EPS &&
              res[i].yield_pct > res[best90].yield_pct))) {
            best90 = i;
        }
    }
    *best95_out = best95;
    *best90_out = best90;
    return best_total;
}

void write_pareto_files(const CombResult res[], int best_total, int best95) {
    int front[TOTAL_COMBS];
    int n_front = 0, i, j, key;
    FILE *fp;

    /* 全部 243 點 */
    fp = fopen("pareto_all.dat", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open pareto_all.dat for writing.\n");
        return;
    }
    fprintf(fp, "# BOM_NT  Yield_pct  EffTotal_NT  Config(R1/R2/R3/R4/R5 tol%%)\n");
    for (i = 0; i < TOTAL_COMBS; i++) {
        fprintf(fp, "%.2f %.4f %.4f ", res[i].bom_cost, res[i].yield_pct, res[i].eff_total_cost);
        print_config(fp, res[i].grade_idx);
        fprintf(fp, "\n");
        if (res[i].is_pareto) {
            front[n_front++] = i;
        }
    }
    fclose(fp);

    /* 前緣點依成本排序 (插入排序) */
    for (i = 1; i < n_front; i++) {
        key = front[i];
        j = i - 1;
        while (j >= 0 && (res[front[j]].bom_cost > res[key].bom_cost + COST_EPS ||
                          (fabs(res[front[j]].bom_cost - res[key].bom_cost) < COST_EPS &&
                           res[front[j]].yield_pct > res[key].yield_pct))) {
            front[j + 1] = front[j];
            j--;
        }
        front[j + 1] = key;
    }

    fp = fopen("pareto_front.dat", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open pareto_front.dat for writing.\n");
    } else {
        fprintf(fp, "# Pareto frontier: BOM_NT  Yield_pct  EffTotal_NT  Config\n");
        for (i = 0; i < n_front; i++) {
            fprintf(fp, "%.2f %.4f %.4f ", res[front[i]].bom_cost,
                    res[front[i]].yield_pct, res[front[i]].eff_total_cost);
            print_config(fp, res[front[i]].grade_idx);
            fprintf(fp, "\n");
        }
        fclose(fp);
    }

    fp = fopen("pareto_best_total.dat", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open pareto_best_total.dat for writing.\n");
    } else {
        fprintf(fp, "%.2f %.4f\n", res[best_total].bom_cost, res[best_total].yield_pct);
        fclose(fp);
    }
    fp = fopen("pareto_best95.dat", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open pareto_best95.dat for writing.\n");
    } else {
        if (best95 >= 0) {
            fprintf(fp, "%.2f %.4f\n", res[best95].bom_cost, res[best95].yield_pct);
        } else {
            fprintf(fp, "# No configuration reached >= 95%% yield.\n");
        }
        fclose(fp);
    }

    /* 90% 與 95% 門檻水平線 */
    fp = fopen("pareto_thresholds.dat", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open pareto_thresholds.dat for writing.\n");
    } else {
        fprintf(fp, "1.2 90.0\n7.8 90.0\n\n1.2 95.0\n7.8 95.0\n");
        fclose(fp);
    }

    printf("\n[Pareto Frontier] %d non-dominated combinations (sorted by BOM):\n", n_front);
    printf("   BOM(NT$) | Yield(%%) | Board Cost per Good Unit(NT$) | R1/R2/R3/R4/R5 (tol %%)\n");
    for (i = 0; i < n_front; i++) {
        printf("   %8.2f | %8.3f | %29.3f | ", res[front[i]].bom_cost,
               res[front[i]].yield_pct, res[front[i]].eff_total_cost);
        print_config(stdout, res[front[i]].grade_idx);
        printf("\n");
    }
}

/* ======================== Stage 2：深度比較 ======================== */

GradeResult run_grade_simulation(const CircuitParams *cfg, const char *label,
                                 const double tol[NUM_RES], int trials,
                                 const char *hist_filename, bool save_scatter,
                                 double conv_yield[], int *conv_count_out) {
    static double samples_mA[MAX_TRIALS];
    int hist_counts[HIST_BINS];
    double max_tol = 0.0, half_span = HIST_HALF_SPAN;
    double span_mA, hist_min, hist_max, bin_width;
    int t, bin, k;
    int pass_count = 0, conv_idx = 0;
    double delta_R3_pct = 0.0, i2_mA, center, rel_pct;
    bool is_pass;
    FILE *fp_pass = NULL, *fp_fail = NULL, *fp_hist;
    GradeResult res;

    for (k = 0; k < NUM_RES; k++) {
        if (tol[k] > max_tol) {
            max_tol = tol[k];
        }
    }
    /* Mode 3 自訂高公差 (>10%) 動態放寬直方圖半寬，避免大量樣本夾入兩端 bin */
    if (max_tol > 10.0) {
        half_span = 0.025 * max_tol;
    }
    span_mA   = fabs(cfg->nom_i2_mA) * half_span;
    hist_min  = cfg->nom_i2_mA - span_mA;
    hist_max  = cfg->nom_i2_mA + span_mA;
    bin_width = (hist_max - hist_min) / (double)HIST_BINS;

    for (k = 0; label[k] != '\0' && k < 39; k++) {
        res.label[k] = label[k];
    }
    res.label[k] = '\0';
    res.trials = trials;
    res.pass_count = 0;
    res.yield_pct = 0.0;
    res.bom_cost = 0.0;
    res.eff_total_cost = 0.0;
    res.mean_mA = 0.0;
    res.std_mA = 0.0;
    res.min_mA = 0.0;
    res.p5_mA = 0.0;
    res.median_mA = 0.0;
    res.p95_mA = 0.0;
    res.max_mA = 0.0;
    res.max_hist_pct = 0.0;

    if (trials <= 0 || trials > MAX_TRIALS) {
        fprintf(stderr, "Error: trials (%d) out of supported range [1, %d].\n",
                trials, MAX_TRIALS);
        return res;
    }

    for (bin = 0; bin < HIST_BINS; bin++) {
        hist_counts[bin] = 0;
    }

    if (save_scatter) {
        fp_pass = fopen("scatter_pass.dat", "w");
        fp_fail = fopen("scatter_fail.dat", "w");
        if (fp_pass == NULL || fp_fail == NULL) {
            fprintf(stderr, "Error: cannot open scatter data files.\n");
            if (fp_pass != NULL) { fclose(fp_pass); fp_pass = NULL; }
            if (fp_fail != NULL) { fclose(fp_fail); fp_fail = NULL; }
        } else {
            fprintf(fp_pass, "# delta_R3_pct  i2_mA (PASS)\n");
            fprintf(fp_fail, "# delta_R3_pct  i2_mA (FAIL)\n");
        }
    }

    for (t = 0; t < trials; t++) {
        i2_mA = simulate_one_trial(cfg, tol, &delta_R3_pct);
        samples_mA[t] = i2_mA;

        is_pass = (i2_mA >= cfg->spec_low_mA && i2_mA <= cfg->spec_high_mA);
        if (is_pass) {
            pass_count++;
        }
        if (t < SCATTER_MAX_PTS) {
            if (is_pass && fp_pass != NULL) {
                fprintf(fp_pass, "%.4f %.6f\n", delta_R3_pct, i2_mA);
            } else if (!is_pass && fp_fail != NULL) {
                fprintf(fp_fail, "%.4f %.6f\n", delta_R3_pct, i2_mA);
            }
        }

        if (i2_mA <= hist_min) {
            bin = 0;
        } else if (i2_mA >= hist_max) {
            bin = HIST_BINS - 1;
        } else {
            bin = (int)((i2_mA - hist_min) / bin_width);
            if (bin >= HIST_BINS) bin = HIST_BINS - 1;
        }
        hist_counts[bin]++;

        if (conv_yield != NULL && conv_idx < NUM_CONV_POINTS &&
            (t + 1) == CONV_POINTS[conv_idx]) {
            conv_yield[conv_idx++] = 100.0 * (double)pass_count / (double)(t + 1);
        }
    }

    if (fp_pass != NULL) fclose(fp_pass);
    if (fp_fail != NULL) fclose(fp_fail);
    if (conv_count_out != NULL) *conv_count_out = conv_idx;

    if (hist_filename != NULL) {
        fp_hist = fopen(hist_filename, "w");
        if (fp_hist == NULL) {
            fprintf(stderr, "Error: cannot open histogram file %s.\n", hist_filename);
        } else {
            fprintf(fp_hist, "# bin_center_mA  rel_freq_pct  count\n");
            for (bin = 0; bin < HIST_BINS; bin++) {
                center = hist_min + ((double)bin + 0.5) * bin_width;
                rel_pct = 100.0 * (double)hist_counts[bin] / (double)trials;
                if (rel_pct > res.max_hist_pct) res.max_hist_pct = rel_pct;
                fprintf(fp_hist, "%.6f %.4f %d\n", center, rel_pct, hist_counts[bin]);
            }
            fclose(fp_hist);
        }
    }

    compute_stats(samples_mA, (size_t)trials, &res.mean_mA, &res.std_mA);
    quicksort_double(samples_mA, 0, trials - 1);

    res.pass_count = pass_count;
    res.yield_pct  = 100.0 * (double)pass_count / (double)trials;
    res.min_mA     = samples_mA[0];
    res.p5_mA      = get_percentile(samples_mA, (size_t)trials, 0.05);
    res.median_mA  = get_percentile(samples_mA, (size_t)trials, 0.50);
    res.p95_mA     = get_percentile(samples_mA, (size_t)trials, 0.95);
    res.max_mA     = samples_mA[trials - 1];
    return res;
}

/* ======================== 檔案與 Gnuplot 腳本輸出 ======================== */

/* 寫出兩條參考線 (vertical = true 為垂直線 x1, x2；否則為水平線 ya, yb) */
void write_two_line_file(const char *filename, double x1, double x2,
                         double ya, double yb, bool vertical) {
    FILE *fp = fopen(filename, "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open reference line file %s.\n", filename);
        return;
    }
    if (vertical) {
        fprintf(fp, "%.6f %.4f\n%.6f %.4f\n\n", x1, ya, x1, yb);
        fprintf(fp, "%.6f %.4f\n%.6f %.4f\n", x2, ya, x2, yb);
    } else {
        fprintf(fp, "%.4f %.6f\n%.4f %.6f\n\n", x1, ya, x2, ya);
        fprintf(fp, "%.4f %.6f\n%.4f %.6f\n", x1, yb, x2, yb);
    }
    fclose(fp);
}

void write_convergence_file(const char *filename, double conv[][NUM_CONV_POINTS],
                            int count) {
    int i;
    FILE *fp = fopen(filename, "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open %s.\n", filename);
        return;
    }
    fprintf(fp, "# Trials_N  Yield_1pct  Yield_Hybrid  Yield_5pct  Yield_10pct\n");
    for (i = 0; i < count; i++) {
        fprintf(fp, "%d %.4f %.4f %.4f %.4f\n", CONV_POINTS[i],
                conv[0][i], conv[1][i], conv[2][i], conv[3][i]);
    }
    fclose(fp);
}

void write_gnuplot_scripts(const CircuitParams *cfg, double y_hist_max,
                           const char *hybrid_label, bool has_best95) {
    FILE *fp;
    double span_hist = fabs(cfg->nom_i2_mA) * HIST_HALF_SPAN;
    double span_scat = fabs(cfg->nom_i2_mA) * 0.11;

    fp = fopen("plot_histogram.plt", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open plot_histogram.plt for writing.\n");
    } else {
        fprintf(fp, "reset\n");
        fprintf(fp, "set title 'Load Current i2 Distribution (N = %d per configuration)'\n", DEEP_TRIALS);
        fprintf(fp, "set xlabel 'Load Current i2 (mA)'\n");
        fprintf(fp, "set ylabel 'Relative Frequency (%%)'\n");
        fprintf(fp, "set xrange [%.2f:%.2f]\n", cfg->nom_i2_mA - span_hist, cfg->nom_i2_mA + span_hist);
        fprintf(fp, "set yrange [0:%.1f]\n", y_hist_max);
        fprintf(fp, "set grid back\n");
        fprintf(fp, "set key top right opaque box\n");
        fprintf(fp, "plot 'hist_tol1.dat' using 1:2 title 'All +/-1%%' with lines lw 2.5 lc rgb '#1E3A8A', \\\n");
        fprintf(fp, "     'hist_hybrid.dat' using 1:2 title 'Optimal Mix (%s)' with lines lw 2.5 lc rgb '#059669', \\\n", hybrid_label);
        fprintf(fp, "     'hist_tol5.dat' using 1:2 title 'All +/-5%%' with lines lw 2.5 lc rgb '#0284C7', \\\n");
        fprintf(fp, "     'hist_tol10.dat' using 1:2 title 'All +/-10%%' with lines lw 2.5 lc rgb '#EA580C', \\\n");
        fprintf(fp, "     'spec_bounds.dat' using 1:2 title 'Spec Bounds (+/-%.1f%%)' with lines lw 2.2 dt 2 lc rgb '#DC2626'\n", cfg->spec_tol_pct);
        fclose(fp);
    }

    fp = fopen("plot_convergence.plt", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open plot_convergence.plt for writing.\n");
    } else {
        fprintf(fp, "reset\n");
        fprintf(fp, "set title 'Monte Carlo Yield Convergence (Log Scale, N = 10 .. %d)'\n", DEEP_TRIALS);
        fprintf(fp, "set xlabel 'Number of Trials (N, Log Scale)'\n");
        fprintf(fp, "set ylabel 'Estimated Yield (%%)'\n");
        fprintf(fp, "set logscale x\n");
        fprintf(fp, "set xrange [9.9:%d]\n", DEEP_TRIALS + 5000);
        fprintf(fp, "set yrange [20:108]\n");
        fprintf(fp, "set grid back\n");
        fprintf(fp, "set key bottom right opaque box\n");
        fprintf(fp, "plot 'yield_conv.dat' using 1:2 title 'All +/-1%%' with lines lw 2.5 lc rgb '#1E3A8A', \\\n");
        fprintf(fp, "     'yield_conv.dat' using 1:3 title 'Optimal Mix (%s)' with lines lw 2.5 dt 2 lc rgb '#059669', \\\n", hybrid_label);
        fprintf(fp, "     'yield_conv.dat' using 1:4 title 'All +/-5%%' with lines lw 2.5 lc rgb '#0284C7', \\\n");
        fprintf(fp, "     'yield_conv.dat' using 1:5 title 'All +/-10%%' with lines lw 2.5 lc rgb '#EA580C'\n");
        fclose(fp);
    }

    fp = fopen("plot_scatter.plt", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open plot_scatter.plt for writing.\n");
    } else {
        fprintf(fp, "reset\n");
        fprintf(fp, "set title 'R3 Deviation vs. Load Current i2 (All +/-5%%, sample %d of %d)'\n",
                SCATTER_MAX_PTS, DEEP_TRIALS);
        fprintf(fp, "set xlabel 'R3 Deviation (%%)'\n");
        fprintf(fp, "set ylabel 'Load Current i2 (mA)'\n");
        fprintf(fp, "set xrange [-5.4:5.4]\n");
        fprintf(fp, "set yrange [%.2f:%.2f]\n", cfg->nom_i2_mA - span_scat, cfg->nom_i2_mA + span_scat);
        fprintf(fp, "set grid back\n");
        fprintf(fp, "set key top right opaque box\n");
        fprintf(fp, "plot 'scatter_pass.dat' using 1:2 title 'Pass' with points pt 7 ps 0.65 lc rgb '#059669', \\\n");
        fprintf(fp, "     'scatter_fail.dat' using 1:2 title 'Fail' with points pt 7 ps 0.65 lc rgb '#DC2626', \\\n");
        fprintf(fp, "     'scatter_spec.dat' using 1:2 title 'Spec Limits' with lines lw 2.2 dt 2 lc rgb '#0F172A'\n");
        fclose(fp);
    }

    fp = fopen("plot_pareto.plt", "w");
    if (fp == NULL) {
        fprintf(stderr, "Error: cannot open plot_pareto.plt for writing.\n");
    } else {
        fprintf(fp, "reset\n");
        fprintf(fp, "set title 'Cost vs. Yield of All 243 Resistor Combinations'\n");
        fprintf(fp, "set xlabel '5-Resistor BOM Cost (NT$)'\n");
        fprintf(fp, "set ylabel 'Circuit Yield (%%)'\n");
        fprintf(fp, "set xrange [1.2:7.8]\n");
        fprintf(fp, "set yrange [18:106]\n");
        fprintf(fp, "set grid back\n");
        fprintf(fp, "set key bottom right opaque box\n");
        fprintf(fp, "plot 'pareto_all.dat' using 1:2 title 'All 243 Combinations' with points pt 7 ps 0.8 lc rgb '#94A3B8', \\\n");
        fprintf(fp, "     'pareto_front.dat' using 1:2 title 'Pareto Frontier' with linespoints lw 2.5 pt 7 ps 1.0 lc rgb '#1E3A8A', \\\n");
        fprintf(fp, "     'pareto_thresholds.dat' using 1:2 title '90%% / 95%% Yield' with lines lw 1.6 dt 2 lc rgb '#EA580C', \\\n");
        if (has_best95) {
            fprintf(fp, "     'pareto_best_total.dat' using 1:2 title 'Lowest Board Cost' with points pt 5 ps 2.2 lc rgb '#059669', \\\n");
            fprintf(fp, "     'pareto_best95.dat' using 1:2 title 'Cheapest >= 95%%' with points pt 9 ps 2.4 lc rgb '#DC2626'\n");
        } else {
            fprintf(fp, "     'pareto_best_total.dat' using 1:2 title 'Lowest Board Cost' with points pt 5 ps 2.2 lc rgb '#059669'\n");
        }
        fclose(fp);
    }
}

/* ======================== 顯示與執行模式 ======================== */

void print_circuit_summary(const CircuitParams *cfg) {
    printf("\n[Nominal Circuit]\n");
    printf("  Resistors : R1=%.1f, R2=%.1f, R3=%.1f, R4=%.1f, R5=%.1f (Ohm)\n",
           cfg->R_nom[0], cfg->R_nom[1], cfg->R_nom[2], cfg->R_nom[3], cfg->R_nom[4]);
    printf("  Sources   : V1=%.2f V, V2=%.2f V\n", cfg->V1, cfg->V2);
    printf("  Nominal I : i1 = %.4f mA, i2 = %.4f mA (Target), i3 = %.4f mA\n",
           cfg->nom_i1_mA, cfg->nom_i2_mA, cfg->nom_i3_mA);
    printf("  Spec Limit: i2 in [%.4f, %.4f] mA (+/-%.1f%%)\n",
           cfg->spec_low_mA, cfg->spec_high_mA, cfg->spec_tol_pct);
}

void print_grade_table(const GradeResult results[], int count) {
    int i;
    printf("\n=====================================================================================================================================\n");
    printf(" Configuration            |    N   |  Mean(mA) |  Std(mA) |  Min(mA) |  P5(mA)  |  Med(mA) |  P95(mA) |  Max(mA) | Yield(%%) |  BOM | Board/Good\n");
    printf("--------------------------+--------+-----------+----------+----------+----------+----------+----------+----------+----------+------+-----------\n");
    for (i = 0; i < count; i++) {
        printf(" %-24s | %6d | %9.4f | %8.4f | %8.4f | %8.4f | %8.4f | %8.4f | %8.4f | %8.3f ",
               results[i].label, results[i].trials, results[i].mean_mA, results[i].std_mA,
               results[i].min_mA, results[i].p5_mA, results[i].median_mA, results[i].p95_mA,
               results[i].max_mA, results[i].yield_pct);
        if (results[i].bom_cost > 0.0) {
            printf("| %4.2f | %9.3f\n", results[i].bom_cost, results[i].eff_total_cost);
        } else {
            printf("|   -  |         -\n");
        }
    }
    printf("=====================================================================================================================================\n");
}

void run_standard_analysis(bool use_time_seed) {
    static CombResult combs[TOTAL_COMBS];
    static double conv[4][NUM_CONV_POINTS];
    CircuitParams cfg;
    GradeResult results[4];
    int grade_sets[4][NUM_RES];
    double tol[NUM_RES];
    const char *labels[4];
    const char *hist_files[4] = {"hist_tol1.dat", "hist_hybrid.dat", "hist_tol5.dat", "hist_tol10.dat"};
    const char *prefix = "Optimal Mix ";
    char hybrid_cfg[24], hybrid_label[40];
    int best_total, best95, best90, hybrid_idx;
    int g, k, conv_count = 0, pos;
    double y_hist_max = 0.0;
    unsigned int seed;
    clock_t t_start = clock();

    seed = use_time_seed ? (unsigned int)time(NULL) : FIXED_SEED;
    srand(seed);

    init_default_circuit(&cfg);
    print_circuit_summary(&cfg);
    printf("  PRNG Seed : %u (%s)\n", seed, use_time_seed ? "time(NULL)" : "Fixed");
    printf("  Prices    : +/-10%% = NT$%.1f, +/-5%% = NT$%.1f, +/-1%% = NT$%.1f per resistor\n",
           GRADE_PRICE[0], GRADE_PRICE[1], GRADE_PRICE[2]);
    printf("  Board cost: NT$%.1f fixed per board (PCB + assembly + test)\n", BOARD_FIXED_COST);

    analyze_sensitivity(&cfg);

    /* ---------- Stage 1 ---------- */
    best_total = run_exhaustive_sweep(&cfg, combs, SWEEP_TRIALS, &best95, &best90);
    write_pareto_files(combs, best_total, best95);

    printf("\n[Champions]\n");
    printf("  Lowest board cost per good unit : ");
    print_config(stdout, combs[best_total].grade_idx);
    printf("  (BOM NT$%.2f, Yield %.3f%%, NT$%.3f per good board)\n",
           combs[best_total].bom_cost, combs[best_total].yield_pct, combs[best_total].eff_total_cost);
    if (best95 >= 0) {
        printf("  Cheapest with Yield >= 95%%      : ");
        print_config(stdout, combs[best95].grade_idx);
        printf("  (BOM NT$%.2f, Yield %.3f%%, NT$%.3f per good board)\n",
               combs[best95].bom_cost, combs[best95].yield_pct, combs[best95].eff_total_cost);
    }
    if (best90 >= 0) {
        printf("  Cheapest with Yield >= 90%%      : ");
        print_config(stdout, combs[best90].grade_idx);
        printf("  (BOM NT$%.2f, Yield %.3f%%, NT$%.3f per good board)\n",
               combs[best90].bom_cost, combs[best90].yield_pct, combs[best90].eff_total_cost);
    }

    /* 若冠軍剛好是全 +/-1%，改用 >=95% 最省料組合作為混合代表 */
    hybrid_idx = best_total;
    if (hybrid_idx == TOTAL_COMBS - 1 && best95 >= 0) {
        hybrid_idx = best95;
    }

    /* ---------- Stage 2 ---------- */
    for (k = 0; k < NUM_RES; k++) {
        grade_sets[0][k] = 2;
        grade_sets[1][k] = combs[hybrid_idx].grade_idx[k];
        grade_sets[2][k] = 1;
        grade_sets[3][k] = 0;
    }
    build_config_label(combs[hybrid_idx].grade_idx, hybrid_cfg);
    pos = 0;
    for (k = 0; prefix[k] != '\0' && pos < (int)sizeof(hybrid_label) - 1; k++) {
        hybrid_label[pos++] = prefix[k];
    }
    for (k = 0; hybrid_cfg[k] != '\0' && pos < (int)sizeof(hybrid_label) - 1; k++) {
        hybrid_label[pos++] = hybrid_cfg[k];
    }
    hybrid_label[pos] = '\0';

    labels[0] = "All +/-1%";
    labels[1] = hybrid_label;
    labels[2] = "All +/-5%";
    labels[3] = "All +/-10%";

    printf("\n[Stage 2] Deep comparison: 4 configurations x %d trials\n", DEEP_TRIALS);
    for (g = 0; g < 4; g++) {
        fill_tol(grade_sets[g], tol);
        results[g] = run_grade_simulation(&cfg, labels[g], tol, DEEP_TRIALS, hist_files[g],
                                          (g == 2), conv[g], &conv_count);
        results[g].bom_cost = bom_of(grade_sets[g]);
        results[g].eff_total_cost = (results[g].pass_count > 0)
            ? (BOARD_FIXED_COST + results[g].bom_cost) / (results[g].yield_pct / 100.0)
            : 1e9;
        if (results[g].max_hist_pct > y_hist_max) {
            y_hist_max = results[g].max_hist_pct;
        }
    }
    print_grade_table(results, 4);

    y_hist_max = (double)((int)(y_hist_max * 1.15) + 1);
    write_two_line_file("spec_bounds.dat", cfg.spec_low_mA, cfg.spec_high_mA, 0.0, y_hist_max, true);
    write_two_line_file("scatter_spec.dat", -5.3, 5.3, cfg.spec_low_mA, cfg.spec_high_mA, false);
    write_convergence_file("yield_conv.dat", conv, conv_count);
    write_gnuplot_scripts(&cfg, y_hist_max, hybrid_cfg, (best95 >= 0));

    printf("\n[Output Files]\n");
    printf("  pareto_all/front/best_total/best95/thresholds.dat, hist_tol1/hybrid/tol5/tol10.dat,\n");
    printf("  spec_bounds.dat, yield_conv.dat, scatter_pass/fail/spec.dat\n");
    printf("  plot_histogram.plt, plot_convergence.plt, plot_scatter.plt, plot_pareto.plt\n");
    printf("  Total simulated trials: %d\n", TOTAL_COMBS * SWEEP_TRIALS + 4 * DEEP_TRIALS);
    printf("  Elapsed time: %.2f s\n", (double)(clock() - t_start) / CLOCKS_PER_SEC);
}

void run_custom_simulation(void) {
    CircuitParams cfg;
    double currents_A[MESH_N], tol[NUM_RES];
    double tol_pct;
    int trials, k;
    GradeResult res;

    srand((unsigned int)time(NULL));
    printf("\n[Custom Simulation Mode]\n");
    printf("Enter 5 nominal resistors R1 R2 R3 R4 R5 (Ohm, all > 0): ");
    for (k = 0; k < NUM_RES; k++) {
        if (scanf("%lf", &cfg.R_nom[k]) != 1 || !(cfg.R_nom[k] > 0.0 && cfg.R_nom[k] < 1e12)) {
            fprintf(stderr, "Invalid resistor value.\n");
            return;
        }
    }
    printf("Enter voltage sources V1 V2 (V): ");
    if (scanf("%lf %lf", &cfg.V1, &cfg.V2) != 2 ||
        !(fabs(cfg.V1) < 1e9 && fabs(cfg.V2) < 1e9)) {
        fprintf(stderr, "Invalid voltage input.\n");
        return;
    }
    printf("Enter resistor tolerance (%%, e.g. 5): ");
    if (scanf("%lf", &tol_pct) != 1 || !(tol_pct > 0.0 && tol_pct < 50.0)) {
        fprintf(stderr, "Tolerance must be between 0 and 50.\n");
        return;
    }
    printf("Enter target current i2 spec limit (%%, e.g. 3): ");
    if (scanf("%lf", &cfg.spec_tol_pct) != 1 || !(cfg.spec_tol_pct > 0.0 && cfg.spec_tol_pct < 1000.0)) {
        fprintf(stderr, "Spec limit must be > 0.\n");
        return;
    }
    printf("Enter number of trials N (100 - %d): ", MAX_TRIALS);
    if (scanf("%d", &trials) != 1 || trials < 100 || trials > MAX_TRIALS) {
        fprintf(stderr, "Trials N must be in [100, %d].\n", MAX_TRIALS);
        return;
    }
    if (!solve_circuit(cfg.R_nom, cfg.V1, cfg.V2, currents_A)) {
        fprintf(stderr, "Error: singular circuit matrix.\n");
        return;
    }
    cfg.nom_i1_mA = currents_A[0] * 1000.0;
    cfg.nom_i2_mA = currents_A[1] * 1000.0;
    cfg.nom_i3_mA = currents_A[2] * 1000.0;
    if (!(fabs(cfg.nom_i2_mA) >= 1e-6)) {
        fprintf(stderr, "Warning: nominal i2 is zero; cannot define percentage spec.\n");
        return;
    }
    cfg.spec_low_mA  = cfg.nom_i2_mA * (1.0 - cfg.spec_tol_pct / 100.0);
    cfg.spec_high_mA = cfg.nom_i2_mA * (1.0 + cfg.spec_tol_pct / 100.0);
    if (cfg.spec_low_mA > cfg.spec_high_mA) {
        swap_double(&cfg.spec_low_mA, &cfg.spec_high_mA);
    }
    for (k = 0; k < NUM_RES; k++) {
        tol[k] = tol_pct;
    }

    print_circuit_summary(&cfg);
    res = run_grade_simulation(&cfg, "Custom", tol, trials, "hist_custom.dat", false, NULL, NULL);
    print_grade_table(&res, 1);
    printf("Custom histogram saved to hist_custom.dat.\n");
}
