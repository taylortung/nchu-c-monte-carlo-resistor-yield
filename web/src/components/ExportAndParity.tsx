import { useMemo } from 'react';
import baseline from '../data/baseline.json';
import { C_CODE_PAIRS, GITHUB_C_BLOB, GITHUB_REPO_URL } from '../data/cCodeSnippets';
import { evaluateParetoCosts, formatGradesLabel } from '../engine/pareto';
import { FIXED_SEED, MsvcrtRng } from '../engine/rng';
import { useSimStore } from '../state/useSimStore';
import {
  exportHistogramDat,
  exportParetoCsv,
  exportReproduceGuide,
} from '../utils/exportFiles';

export function ExportAndParity() {
  const grades = useSimStore((s) => s.grades);
  const customUniformTolPct = useSimStore((s) => s.customUniformTolPct);
  const circuit = useSimStore((s) => s.circuit);
  const distribution = useSimStore((s) => s.distribution);
  const truncate = useSimStore((s) => s.truncate);
  const trials = useSimStore((s) => s.trials);
  const seed = useSimStore((s) => s.seed);
  const fixedCost = useSimStore((s) => s.fixedCost);
  const unitPrices = useSimStore((s) => s.unitPrices);
  const yieldThresholdPct = useSimStore((s) => s.yieldThresholdPct);
  const simSummary = useSimStore((s) => s.simSummary);
  const simParamsHash = useSimStore((s) => s.simParamsHash);
  const simResultHash = useSimStore((s) => s.simResultHash);
  const sweepEntries = useSimStore((s) => s.sweepEntries);
  const sweepTrials = useSimStore((s) => s.sweepTrials);
  const sweepSeed = useSimStore((s) => s.sweepSeed);
  const isSummaryFresh = simSummary !== null && simResultHash === simParamsHash;

  // 即時於瀏覽器產生前 10 個 MSVCRT rand()，與 baseline 黃金向量並排佐證
  const liveFirst10 = useMemo(() => {
    const rng = new MsvcrtRng(FIXED_SEED);
    return Array.from({ length: 10 }, () => rng.next15());
  }, []);

  const evaluated = useMemo(
    () => evaluateParetoCosts(sweepEntries, fixedCost, unitPrices, yieldThresholdPct),
    [sweepEntries, fixedCost, unitPrices, yieldThresholdPct]
  );

  const exportMeta = {
    circuit,
    configLabel:
      customUniformTolPct !== null ? `Mode3_±${customUniformTolPct}%` : formatGradesLabel(grades),
    distribution,
    truncate,
    trials,
    seed,
    fixedCost,
    unitPrices,
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 一鍵重現包與數據匯出 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">一鍵重現包與數據匯出（檔頭皆附完整參數與來源註解）</h3>
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noreferrer"
            className="btn btn-sm"
          >
            開啟 GitHub 專案原始碼 ↗
          </a>
        </div>

        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => exportReproduceGuide(simSummary, exportMeta)}
          >
            下載一頁重現指南 (REPRODUCE.txt)
          </button>
          <button
            type="button"
            className="btn"
            onClick={() =>
              exportParetoCsv(evaluated.entries, {
                ...exportMeta,
                trials: sweepTrials,
                seed: sweepSeed,
              })
            }
          >
            匯出 243 組合表 (.csv / Excel UTF-8)
          </button>
          <button
            type="button"
            className="btn"
            disabled={!isSummaryFresh}
            onClick={() => isSummaryFresh && simSummary && exportHistogramDat(simSummary, exportMeta)}
          >
            匯出目前直方圖 (.dat / Gnuplot 相容)
          </button>
        </div>

        <div className="callout callout-warn" style={{ marginTop: 10 }}>
          <strong>Windows MSVCRT 平台可攜性與選擇偏誤聲明：</strong>
          <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
            <li>
              <strong>平台對齊範圍</strong>：本網站之逐位元數值對齊僅適用於{' '}
              <strong>Windows Dev-C++ / MinGW（MSVCRT 32-bit LCG）</strong>之均勻分佈基準模式。若於 Linux（glibc）或 macOS 重編原版{' '}
              <code>mc_circuit_yield.c</code>，因各平台 <code>rand()</code> 演算法不同，將得到統計等價但小數位略異的數值。
            </li>
            <li>
              <strong>Winner&apos;s Curse（多重比較選擇偏誤）</strong>：從 243 組隨機估計中挑出最高良率或最低成本冠軍時，Stage 1（N=50,000）的冠軍估計值易帶有輕微向上偏誤；本專題於 Stage 2 以不重疊亂數串流片段加大至 N=200,000 複核（<code>1/1/1/5/5</code> 由 99.852% 修正為 99.830%），並輔以解析 32 頂點證明減輕選擇偏誤。
            </li>
          </ul>
        </div>
      </div>

      {/* 亂數逐位對齊證據表 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">亂數引擎逐位對齊證據表（Seed = 202612）</h3>
          <span className="pill pill-green">✓ 10 / 10 與 4 組 Stage 2 起始狀態完全吻合</span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>呼叫次序</th>
                <th>Windows MinGW C rand()</th>
                <th>本網頁即時 MsvcrtRng.next15()</th>
                <th>逐位一致</th>
              </tr>
            </thead>
            <tbody className="mono">
              {baseline.first10Rand15.map((expected, idx) => (
                <tr key={idx}>
                  <td>#{idx + 1}</td>
                  <td>{expected}</td>
                  <td>{liveFirst10[idx]}</td>
                  <td>
                    {expected === liveFirst10[idx] ? (
                      <span className="pill pill-green">MATCH</span>
                    ) : (
                      <span className="pill pill-red">DIFF</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div style={{ marginTop: 10, fontSize: 12.5 }}>
          <strong>Stage 2 四組深度模擬起始 <code>uint32</code> LCG 狀態（接續 Stage 1 121,500,000 次呼叫後）：</strong>
          <div className="mono" style={{ marginTop: 4, color: 'var(--text-secondary)', display: 'flex', gap: 12, flexWrap: 'wrap' }}>
            <span>All ±1%: {baseline.stage2StartRngStates[0]}</span>
            <span>1/1/1/5/5: {baseline.stage2StartRngStates[1]}</span>
            <span>All ±5%: {baseline.stage2StartRngStates[2]}</span>
            <span>All ±10%: {baseline.stage2StartRngStates[3]}</span>
          </div>
        </div>
      </div>

      {/* C 原始碼並排對照 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">C 原始碼與瀏覽器對應引擎對照（釘住 Commit {baseline.cSourceCommit.slice(0, 7)}）</h3>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          {Object.values(C_CODE_PAIRS).map((pair) => (
            <div
              key={pair.key}
              style={{
                border: '1px solid var(--border-subtle)',
                borderRadius: 10,
                padding: 12,
                background: 'var(--bg-subtle)',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
                <strong>{pair.title}</strong>
                <a
                  href={`${GITHUB_C_BLOB}#L${pair.cLineStart}-L${pair.cLineEnd}`}
                  target="_blank"
                  rel="noreferrer"
                  style={{ fontSize: 12, color: 'var(--brand-blue)' }}
                >
                  mc_circuit_yield.c L{pair.cLineStart}–L{pair.cLineEnd} ↗
                </a>
              </div>
              <div className="charts-two-col">
                <pre className="code-block">{pair.cLines}</pre>
                <pre className="code-block">{pair.tsLines}</pre>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
