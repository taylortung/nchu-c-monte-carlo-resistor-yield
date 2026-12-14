import type {
  CircuitParams,
  DistributionMode,
  EvaluatedComb,
  SimulationSummary,
} from '../engine/types';

function downloadText(filename: string, content: string, mime = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export interface ExportMeta {
  circuit: CircuitParams;
  configLabel: string;
  distribution: DistributionMode;
  truncate: boolean;
  trials: number;
  seed: number;
  fixedCost: number;
  unitPrices: [number, number, number];
}

function buildHeaderComments(meta: ExportMeta): string[] {
  const ts = new Date().toISOString();
  return [
    `# Source: Three-Mesh Circuit Monte Carlo Yield & Cost Optimizer (taylortung / NCHU EECS)`,
    `# Generated_UTC: ${ts}`,
    `# Circuit: R=[${meta.circuit.rNom.join(',')}] Ohm, V1=${meta.circuit.v1} V, V2=${meta.circuit.v2} V, Spec=+/-${meta.circuit.specTolPct}%`,
    `# Config: ${meta.configLabel}, Distribution=${meta.distribution}, Truncated=${meta.truncate}, N=${meta.trials}, Seed=${meta.seed}`,
    `# CostModel: F=NT$${meta.fixedCost}, Prices(10%/5%/1%)=[${meta.unitPrices.join(',')}] NT$`,
  ];
}

/** 匯出 243 組合完整表（UTF-8 BOM，Windows Excel 開啟中文零亂碼） */
export function exportParetoCsv(entries: EvaluatedComb[], meta: ExportMeta): void {
  const header = buildHeaderComments(meta).join('\r\n');
  const cols =
    'Index,Config(R1/R2/R3/R4/R5),BOM_NT$,Yield_pct,Wilson_Low_pct,Wilson_High_pct,Fail_Count,Trials,Eff_Board_Cost_NT$,Is_Pareto';
  const rows = entries.map((e) =>
    [
      e.index,
      e.label,
      e.bom.toFixed(2),
      e.yieldPct.toFixed(4),
      e.wilson.lowPct.toFixed(4),
      e.wilson.highPct.toFixed(4),
      e.wilson.failCount,
      e.trials,
      e.effTotal.toFixed(4),
      e.isPareto ? 'YES' : 'NO',
    ].join(',')
  );
  const bomUtf8 = '\uFEFF';
  downloadText(
    `pareto_243_F${meta.fixedCost}.csv`,
    `${bomUtf8}${header}\r\n${cols}\r\n${rows.join('\r\n')}\r\n`,
    'text/csv;charset=utf-8'
  );
}

/** 匯出當前模擬直方圖（與原版 Gnuplot hist_*.dat 欄位完全相容） */
export function exportHistogramDat(summary: SimulationSummary, meta: ExportMeta): void {
  const header = buildHeaderComments(meta).join('\n');
  const lines = summary.bins.map(
    (b) => `${b.center.toFixed(6)} ${b.relPct.toFixed(4)} ${b.count}`
  );
  downloadText(
    `hist_${meta.configLabel.replace(/\//g, '-')}.dat`,
    `${header}\n# bin_center_mA  rel_freq_pct  count\n${lines.join('\n')}\n`
  );
}

/** 匯出一頁重現說明 REPRODUCE.txt（含 Dev-C++ / MinGW 指令與 MSVCRT 平台但書） */
export function exportReproduceGuide(summary: SimulationSummary | null, meta: ExportMeta): void {
  const lines = [
    '====================================================================',
    '  三網目電路蒙地卡羅良率與成本最佳化 — 一鍵重現指南 (REPRODUCE.txt)',
    '  專案倉庫：https://github.com/taylortung/nchu-c-monte-carlo-resistor-yield',
    '====================================================================',
    '',
    '1. 當前網頁模擬條件',
    `   - 標稱電阻 R1~R5 : [${meta.circuit.rNom.join(', ')}] Ohm`,
    `   - 獨立電壓源     : V1 = ${meta.circuit.v1} V, V2 = ${meta.circuit.v2} V`,
    `   - 負載電流規格   : i2 標稱值 ±${meta.circuit.specTolPct}%`,
    `   - 公差配置       : ${meta.configLabel}`,
    `   - 分佈模型       : ${meta.distribution} (截斷: ${meta.truncate ? '拒絕抽樣截斷於 ±tol%' : '否'})`,
    `   - 模擬次數 / 種子: N = ${meta.trials}, Seed = ${meta.seed}`,
    `   - 成本模型       : 固定成本 F = NT$${meta.fixedCost}, 單價(10%/5%/1%) = [${meta.unitPrices.join(', ')}] NT$`,
    summary
      ? `   - 實測良率       : ${summary.wilson.yieldPct.toFixed(3)}% (95% Wilson CI: ${summary.wilson.lowPct.toFixed(3)}% ~ ${summary.wilson.highPct.toFixed(3)}%, 失敗 ${summary.failCount}/${summary.trials})`
      : '   - 實測良率       : (尚未執行單組模擬)',
    '',
    '2. 使用原版 C 語言程式重現基準數據 (Windows Dev-C++ / MinGW GCC)',
    '   (註：原版 C Mode 1 僅重現固定基準電路＋均勻分佈＋Seed 202612；常態分佈與自訂混搭為網頁延伸功能)',
    '   gcc -std=c99 -O2 -Wall -Wextra -Wpedantic -Werror mc_circuit_yield.c -lm -o mc_circuit_yield.exe',
    '   ./mc_circuit_yield.exe',
    '   (執行後選擇 [1] Full Analysis Fixed Seed 202612，即可產出 14 份 .dat 與 4 份 .plt)',
    '',
    '3. 平台可攜性與對齊範圍但書',
    '   - 本網頁引擎之「逐位元數值對齊」僅適用於 Windows Dev-C++ / MinGW (MSVCRT rand())',
    '     之均勻分佈基準模式。',
    '   - 若於 Linux (glibc) 或 macOS 重編 mc_circuit_yield.c，因各平台 rand() 演算法不同，',
    '     將得到統計等價但小數位略異的數值；最佳方案 (1/1/1/5/5) 與工程結論維持不變。',
    '   - 常態分佈 (Gaussian) 為本網頁延伸探索功能，原版 C 程式採用保守均勻分佈。',
    '',
  ];
  downloadText('REPRODUCE.txt', lines.join('\r\n'));
}

/** 以 2× 解析度匯出指定 Canvas 為帶實心背景與參數註腳的 PNG */
export function exportCanvasPng(
  canvas: HTMLCanvasElement | null,
  filename: string,
  caption: string,
  bgColor: string,
  textColor: string
): void {
  if (!canvas) return;
  const footerH = 36;
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height + footerH;
  const ctx = out.getContext('2d');
  if (!ctx) return;

  ctx.fillStyle = bgColor;
  ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(canvas, 0, 0);

  ctx.fillStyle = textColor;
  ctx.font = '12px "Cascadia Mono", ui-monospace, monospace';
  ctx.fillText(caption, 14, out.height - 13);

  const url = out.toDataURL('image/png');
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
}
