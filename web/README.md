# 三網目電路蒙地卡羅良率與成本最佳化 — 前端互動驗證層

本目錄為原版 C 語言專題（`../mc_circuit_yield.c`）之純前端靜態互動模擬平台，透過 GitHub Actions 自動部署至 GitHub Pages。

## 技術架構
- **前端框架**：React + TypeScript + Vite + Zustand
- **運算引擎**：純 TypeScript Web Worker（`src/engine/`），以 `Math.imul` 1:1 精準重現 Windows MinGW MSVCRT 32-bit LCG 與 30-bit 雙 `rand()` 均勻抽樣，於固定種子 `202612` 下與原版 C 輸出 14 份 `.dat` 逐位對齊
- **圖表繪製**：高解析原生 HTML5 Canvas 2D ＋ 互動 SVG 電路（零外部 CDN、零大型圖表套件依賴）
- **自動化測試**：Vitest 三層測試（快速單元＆不變性測試 ＋ 完整 1,295 萬次 C 引擎對齊測試）

## 本機開發與驗證指令
```bash
npm ci
npm run baseline:check   # 驗證 baseline.json 與上層 14 份 .dat 一致
npm run dev              # 啟動本機開發預覽
npm test                 # 執行第一層快速單元與不變性測試
npm run test:parity      # 執行第二層完整 1,295 萬次 C 逐位對齊測試
npm run build            # 型別檢查並輸出靜態檔案至 dist/
npm run check:pii        # 掃描零個資、零本機路徑、零 sourcemap
```
