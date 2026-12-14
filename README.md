# 電阻公差之三網目電路蒙地卡羅良率與成本最佳化

**國立中興大學 計算機程式設計（2026 Fall）期末專題**  
- **作者**：taylortung（國立中興大學 電機資訊學院｜公開作品集匿名代稱，無個人隱私資料）  
- **開發環境**：C 語言（Dev-C++ / MinGW GCC，相容 `gnu89`／`C99`／`C11`）＋ Gnuplot  
- **線上互動模擬驗證網站（Live Demo）**：👉 **[https://taylortung.github.io/nchu-c-monte-carlo-resistor-yield/](https://taylortung.github.io/nchu-c-monte-carlo-resistor-yield/)**（免安裝，瀏覽器 1:1 重現 Windows MinGW 30-bit LCG 引擎並互動探索 243 組合柏拉圖、固定成本 `F` 解析下包絡與 32 頂點證明）

---

## 專題簡介

本專題以三網目雙電源直流電路（5 顆電阻 `R1=100, R2=220, R3=330, R4=150, R5=100 Ω`、`V1=12 V, V2=5 V`、目標負載電流 `i2 = 11.4441 mA ± 3%`）為研究對象，結合**高斯消去法**、**30-bit 雙 `rand()` 均勻抽樣**、**$3^5 = 243$ 種公差組合三進位全窮舉**、**柏拉圖非支配前緣最佳化**與**平均 $O(N \log N)$ 快速排序**，在測試筆電單核心約 1 秒等級內（實測 `0.92 s`）完成 **1,295 萬次**蒙地卡羅電路模擬，量化找出最經濟實惠的電阻公差搭配方案。

### 核心實測成果（Windows MinGW / Seed: `202612`）
- **5 顆電阻變異數貢獻排行**（等相對公差之線性近似）：`R3 (44.17%)` > `R1 (30.31%)` > `R2 (16.84%)` > `R4 (6.74%)` > `R5 (1.93%)`（前三名合計占 **91.32%**）。
- **整板良品總成本冠軍**：`1/1/1/5/5`（僅前三敏感電阻升級 `±1%`、其餘維持 `±5%`）— 5 顆料錢 `NT$5.50`（比全 `±1%` 省 **26.7%**）、Stage 2 深度良率 **99.83% ± 0.02%**（`N = 200,000`，95% 信賴區間；全 `±5%` 之 95% 半寬為 `±0.21%`）、整板每片良品成本 `NT$25.54` 全場最低；外部解析敏感度驗證顯示於固定成本 `F ∈ [NT$20, NT$500]` 穩坐唯一冠軍（`F = NT$10` 附近亦僅差 `0.12%`）。
- **良率 ≥ 95% 最省料方案**：`1/1/1/5/10`（料錢 `NT$5.30`、Stage 1 良率 **98.43% ± 0.11%**）。
- **100% 良率最省料方案**：`1/1/1/1/5`（料錢 `NT$6.50`；外部解析證明因負載電流 $i_2$ 對各 $R_k$ 在公差盒內單調，極值必落於 $2^5 = 32$ 個角落，`i2 ∈ [11.125, 11.764] mA` 全在 `[11.101, 11.787] mA` 規格內，**100% 良率為理論保證**，完全支配 `NT$7.50` 全 `±1%`）。
- **模型假設備註**：模擬採用公差範圍內獨立均勻分佈作為保守假設；`F ∈ [NT$20, NT$500]` 掃描與 32 角落單調極值屬於獨立解析驗證，未額外編寫於主 C 程式內。

---

## 檔案清單

| 檔案 | 說明 |
| :--- | :--- |
| `mc_circuit_yield.c` | 主程式原始碼（約 1,050 行，無第三方相依，`gnu89`／`C99`／`C11` 與 `-fanalyzer` 皆零警告） |
| `電阻公差蒙地卡羅最佳化_期末專題簡報_v2.01_20261213_FINAL.pptx` | 完整 22 頁期末專題簡報（公開版，已 100% 內嵌全部字型：`Noto Sans TC`、`Noto Sans TC Black`、`Cascadia Mono`，跨機不跑版） |
| `電阻公差蒙地卡羅最佳化_期末專題簡報_v2.01_20261213_FINAL.pdf` | 同名簡報高解析 PDF 備份（零跑版保證） |
| `export_png.plt` | Gnuplot 批次匯出腳本（產出 4 張 1200×720 高解析 PNG） |
| `plot_histogram.plt` / `plot_convergence.plt` / `plot_scatter.plt` / `plot_pareto.plt` | 由 C 程式自動產生之 4 份 Gnuplot 互動檢視腳本 |
| `fig1_histogram.png` ～ `fig4_pareto.png` | 4 張實繪分析圖（分佈、對數收斂、R3 散佈、243 組合柏拉圖） |
| `*.dat` | 程式輸出之模擬數據檔（共 14 份：`pareto_all.dat`、`pareto_front.dat`、`pareto_best_total.dat`、`pareto_best95.dat`、`pareto_thresholds.dat`、`hist_tol1.dat`、`hist_hybrid.dat`、`hist_tol5.dat`、`hist_tol10.dat`、`spec_bounds.dat`、`yield_conv.dat`、`scatter_pass.dat`、`scatter_fail.dat`、`scatter_spec.dat`） |
| `web/` | 線上互動模擬驗證層（純前端靜態網頁＋Web Worker，由 `.github/workflows/deploy-pages.yml` 自動部署至 GitHub Pages） |

---

## 編譯與執行方式

### 1. Dev-C++ 操作
1. 以 Dev-C++ 開啟 `mc_circuit_yield.c`。
2. 經典版 Dev-C++ 5.11 預設標準（`gnu89`）與新版 Dev-C++ 6.3（`C99`/`C11`）皆可直接 **0 Errors, 0 Warnings** 編譯，無須額外修改設定。
3. 按 `F11`（編譯並執行），輸入 `1` 即可完整輸出所有 14 份 `.dat` 與 4 份 `.plt`（於 Windows Dev-C++／MinGW 環境下可逐位重現本專案基準數據；其他平台如 Linux glibc 因 `rand()` 實作不同，小數位略有差異但最佳配置與結論相同）。
4. 注意：若執行 `Mode 2`（時間種子模式）會覆寫同目錄的 `.dat` 與 `plot_*.plt`，測試後可用 `git checkout -- *.dat plot_*.plt` 還原基準數據。

### 2. 命令列編譯（MinGW GCC）
```bash
gcc -std=c99 -O2 -Wall -Wextra -Wpedantic -Werror mc_circuit_yield.c -lm -o mc_circuit_yield.exe
./mc_circuit_yield.exe
```

### 3. Gnuplot 繪圖（需 Gnuplot 5.0 以上版本）
- **互動檢視**：開啟 Gnuplot，切換工作目錄至此資料夾後輸入：
  ```gnuplot
  load 'plot_histogram.plt'
  load 'plot_convergence.plt'
  load 'plot_scatter.plt'
  load 'plot_pareto.plt'
  ```
- **批次匯出高解析 PNG**：
  ```bash
  gnuplot export_png.plt
  ```
