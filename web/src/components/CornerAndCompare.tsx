import { useMemo } from 'react';
import { analyzeCorners } from '../engine/corners';
import { solveNominal } from '../engine/kvl';
import { bomOfGrades, formatGradesLabel, gradesToIndex, gradesToTol } from '../engine/pareto';
import { ciOverlaps, wilsonInterval } from '../engine/stats';
import type { Vec5 } from '../engine/types';
import { computeCircuitHash, useSimStore } from '../state/useSimStore';

export function CornerAndCompare() {
  const grades = useSimStore((s) => s.grades);
  const customUniformTolPct = useSimStore((s) => s.customUniformTolPct);
  const circuit = useSimStore((s) => s.circuit);
  const distribution = useSimStore((s) => s.distribution);
  const truncate = useSimStore((s) => s.truncate);
  const fixedCost = useSimStore((s) => s.fixedCost);
  const unitPrices = useSimStore((s) => s.unitPrices);
  const simSummary = useSimStore((s) => s.simSummary);
  const sweepEntries = useSimStore((s) => s.sweepEntries);
  const sweepCircuitHash = useSimStore((s) => s.sweepCircuitHash);
  const sweepSeed = useSimStore((s) => s.sweepSeed);
  const pkSlots = useSimStore((s) => s.pkSlots);

  const loadPkSlot = useSimStore((s) => s.loadPkSlot);
  const removePkSlot = useSimStore((s) => s.removePkSlot);
  const pinCurrentToPk = useSimStore((s) => s.pinCurrentToPk);

  const tolPct: Vec5 = useMemo(
    () =>
      customUniformTolPct !== null
        ? [
            customUniformTolPct,
            customUniformTolPct,
            customUniformTolPct,
            customUniformTolPct,
            customUniformTolPct,
          ]
        : gradesToTol(grades),
    [grades, customUniformTolPct]
  );

  const nom = useMemo(() => solveNominal(circuit), [circuit]);
  const cornerRes = useMemo(
    () => analyzeCorners(circuit, tolPct, distribution, truncate),
    [circuit, tolPct, distribution, truncate]
  );

  // 水平尺規比例計算
  const rulerBounds = useMemo(() => {
    const vals = [nom.specLowmA, nom.specHighmA, cornerRes.minmA, cornerRes.maxmA];
    if (simSummary && simSummary.trials > 0) {
      vals.push(simSummary.minmA, simSummary.maxmA);
    }
    const lo = Math.min(...vals);
    const hi = Math.max(...vals);
    const pad = Math.max((hi - lo) * 0.14, 0.05);
    return { lo: lo - pad, hi: hi + pad };
  }, [nom, cornerRes, simSummary]);

  const pctPos = (v: number) =>
    ((v - rulerBounds.lo) / Math.max(1e-6, rulerBounds.hi - rulerBounds.lo)) * 100;

  // 計算 PK 各方案比較指標（不保留原始樣本，直接引用 sweep 快取或當下模擬聚合）
  const pkRows = useMemo(() => {
    const all1Bom = 5 * unitPrices[2];
    return pkSlots.map((slot) => {
      const idx = slot.customUniformTolPct === null ? gradesToIndex(slot.grades) : -1;
      const sweepHit = idx >= 0 ? sweepEntries[idx] : null;
      const bom = slot.customUniformTolPct === null ? bomOfGrades(slot.grades, unitPrices) : null;
      const wilson =
        slot.summary?.wilson ??
        (sweepHit ? wilsonInterval(sweepHit.passCount, sweepHit.trials) : wilsonInterval(0, 0));
      const p = wilson.yieldPct / 100;
      const effCost = bom !== null && p > 0 ? (fixedCost + bom) / p : null;
      const savePct = bom !== null ? ((all1Bom - bom) / all1Bom) * 100 : null;
      const cTol: Vec5 =
        slot.customUniformTolPct !== null
          ? [
              slot.customUniformTolPct,
              slot.customUniformTolPct,
              slot.customUniformTolPct,
              slot.customUniformTolPct,
              slot.customUniformTolPct,
            ]
          : gradesToTol(slot.grades);
      const cAnal = analyzeCorners(circuit, cTol, distribution, truncate);
      const currentCircuitHash = computeCircuitHash(circuit, distribution, truncate);
      const isSlotStale = slot.provenance
        ? slot.provenance.circuitHash !== currentCircuitHash
        : sweepCircuitHash !== currentCircuitHash;
      const sourceLabel = slot.provenance
        ? `N=${slot.provenance.trials.toLocaleString()} · seed ${slot.provenance.seed}${isSlotStale ? ' (舊條件)' : ''}`
        : sweepHit
          ? `Sweep N=${sweepHit.trials.toLocaleString()} · seed ${sweepSeed}${isSlotStale ? ' (舊條件)' : ''}`
          : '—';

      return {
        slot,
        bom,
        wilson,
        effCost,
        savePct,
        corners: cAnal,
        sourceLabel,
      };
    });
  }, [pkSlots, sweepEntries, sweepSeed, unitPrices, fixedCost, circuit, distribution, truncate]);

  const bestPkRow = useMemo(() => {
    const valid = pkRows.filter((r) => r.effCost !== null);
    if (valid.length === 0) return null;
    return valid.reduce((a, b) => ((a.effCost ?? 1e9) < (b.effCost ?? 1e9) ? a : b));
  }, [pkRows]);

  const currentLabel =
    customUniformTolPct !== null ? `Mode 3 (±${customUniformTolPct}%)` : formatGradesLabel(grades);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 32 頂點解析單調性證明卡片 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            模組 D · 2⁵ = 32 極端頂點（Worst-Case Corners）解析驗證 — {currentLabel}
          </h3>
          {cornerRes.isZeroDefectGuaranteed ? (
            <span className="pill pill-green">✓ 解析單調性成立：100% 理論零缺陷保證</span>
          ) : cornerRes.allInsideSpec && !cornerRes.isHardBoundedDist ? (
            <span className="pill pill-amber">⚠ 未截斷常態無界：不構成 100% 零缺陷保證</span>
          ) : (
            <span className="pill pill-red">✕ 頂點超出規格帶：存在不合格區域</span>
          )}
        </div>

        {/* 狀態連動說明 */}
        {cornerRes.isZeroDefectGuaranteed ? (
          <div className="callout callout-ok" style={{ marginBottom: 12 }}>
            <strong>解析單調性定理成立：</strong>32 頂點全域極值{' '}
            <code className="mono">
              [{cornerRes.minmA.toFixed(4)}, {cornerRes.maxmA.toFixed(4)}] mA
            </code>{' '}
            完全落於規格帶{' '}
            <code className="mono">
              [{nom.specLowmA.toFixed(4)}, {nom.specHighmA.toFixed(4)}] mA
            </code>{' '}
            內（下餘裕 <code className="mono">+{cornerRes.marginLowmA.toFixed(4)} mA</code>、上餘裕{' '}
            <code className="mono">+{cornerRes.marginHighmA.toFixed(4)} mA</code>），在目前硬邊界分佈下{' '}
            <strong>100% 良率為數學保證</strong>。
          </div>
        ) : cornerRes.allInsideSpec && !cornerRes.isHardBoundedDist ? (
          <div className="callout callout-warn" style={{ marginBottom: 12 }}>
            <strong>分佈邊界連動提醒：</strong>雖然 ±tol% 公差盒的 32 頂點全落於規格內，但您目前選擇的是
            <strong>未截斷常態分佈</strong>（支撐集無界），極端尾端仍有機率越界，故良率嚴格小於 100%，零缺陷徽章已自動解除。
          </div>
        ) : (
          <div className="callout callout-info" style={{ marginBottom: 12 }}>
            32 頂點全域極值為{' '}
            <code className="mono">
              [{cornerRes.minmA.toFixed(4)}, {cornerRes.maxmA.toFixed(4)}] mA
            </code>
            ，超出規格帶{' '}
            <code className="mono">
              [{nom.specLowmA.toFixed(4)}, {nom.specHighmA.toFixed(4)}] mA
            </code>
            ，因此該配置在最壞公差組合下會出現超標樣本。
          </div>
        )}

        {/* 視覺化電流區間尺規 */}
        <div style={{ padding: '14px 8px 6px' }}>
          <div style={{ position: 'relative', height: 54, background: 'var(--bg-subtle)', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
            {/* 規格帶 */}
            <div
              title={`合格規格帶 [${nom.specLowmA.toFixed(4)}, ${nom.specHighmA.toFixed(4)}] mA`}
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${pctPos(nom.specLowmA)}%`,
                width: `${Math.max(1, pctPos(nom.specHighmA) - pctPos(nom.specLowmA))}%`,
                background: 'var(--brand-green-soft)',
                borderLeft: '2px dashed var(--brand-green)',
                borderRight: '2px dashed var(--brand-green)',
              }}
            />

            {/* 32 頂點區間條 */}
            <div
              title={`32 頂點全域極值 [${cornerRes.minmA.toFixed(4)}, ${cornerRes.maxmA.toFixed(4)}] mA`}
              style={{
                position: 'absolute',
                top: 12,
                height: 11,
                borderRadius: 6,
                left: `${pctPos(cornerRes.minmA)}%`,
                width: `${Math.max(1.5, pctPos(cornerRes.maxmA) - pctPos(cornerRes.minmA))}%`,
                background: cornerRes.allInsideSpec ? '#0284c7' : '#dc2626',
              }}
            />

            {/* MC 實測 [P5, P95] 區間條 */}
            {simSummary && simSummary.trials > 0 && simSummary.p95mA > simSummary.p5mA && (
              <div
                title={`蒙地卡羅實測 [P5, P95] = [${simSummary.p5mA.toFixed(4)}, ${simSummary.p95mA.toFixed(4)}] mA`}
                style={{
                  position: 'absolute',
                  top: 31,
                  height: 11,
                  borderRadius: 6,
                  left: `${pctPos(simSummary.p5mA)}%`,
                  width: `${Math.max(1.5, pctPos(simSummary.p95mA) - pctPos(simSummary.p5mA))}%`,
                  background: '#f59e0b',
                }}
              />
            )}
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-muted)', marginTop: 6, flexWrap: 'wrap', gap: 8 }}>
            <span>
              <strong style={{ color: 'var(--brand-green)' }}>■ 綠色區域</strong>：合格規格帶
            </span>
            <span>
              <strong style={{ color: '#0284c7' }}>▬ 上排藍/紅條</strong>：32 頂點解析全域極值
            </span>
            <span>
              <strong style={{ color: '#d97706' }}>▬ 下排金條</strong>：蒙地卡羅實測 [P5, P95]
            </span>
          </div>
        </div>

        {/* 3 行可展開解析單調性證明 */}
        <details className="drawer" style={{ marginTop: 10 }}>
          <summary>展開解析證明：為何 32 頂點必含公差盒內全域極值（不論 V1、V2 正負）？</summary>
          <div style={{ marginTop: 8, fontSize: 12.5, lineHeight: 1.65 }}>
            <p style={{ margin: '0 0 6px' }}>
              1. 本三網目線性電阻網路之 KVL 係數矩陣對單一電阻 <code>R_k</code> 為正定秩 1 仿射更新（<code>M(R_k) = M_0 + R_k e_k e_kᵀ</code>，且 <code>det M &gt; 0</code>）。
            </p>
            <p style={{ margin: '0 0 6px' }}>
              2. 固定其餘四顆電阻時，由 Cramer 法則得 <code>i2(R_k) = (a·R_k + b) / (c·R_k + d)</code>（分式線性函數），其偏導數 <code>∂i2/∂R_k = (ad − bc) / (c·R_k + d)²</code> 分子為常數、分母恆正，故於 <code>R_k &gt; 0</code> 全區間單調。
            </p>
            <p style={{ margin: 0 }}>
              3. 對任意盒內點依序將 <code>R1 → R5</code> 逐維推向端點 <code>±tol_k</code>，即可嚴格證明全域極大與極小值必達於 <code>2⁵ = 32</code> 個頂點之一。
            </p>
          </div>
        </details>

        {/* 預設折疊：32 頂點完整明細表 */}
        <details className="drawer" style={{ marginTop: 8 }}>
          <summary>展開全部 32 個極端角點明細（高亮最小與最大端點）</summary>
          <div className="table-scroll" style={{ marginTop: 8, maxHeight: 260 }}>
            <table className="data-table">
              <thead>
                <tr>
                  <th>#</th>
                  <th>極性 (R1..R5)</th>
                  <th>i2 (mA)</th>
                  <th>規格判定</th>
                </tr>
              </thead>
              <tbody className="mono">
                {cornerRes.corners.map((c) => {
                  const isExtreme =
                    c.cornerIdx === cornerRes.minCorner.cornerIdx ||
                    c.cornerIdx === cornerRes.maxCorner.cornerIdx;
                  return (
                    <tr key={c.cornerIdx} className={isExtreme ? 'row-highlight' : ''}>
                      <td>{c.cornerIdx + 1}</td>
                      <td>{c.signs.map((s) => (s > 0 ? '+' : '−')).join(' ')}</td>
                      <td>
                        <strong>{c.i2mA.toFixed(4)}</strong>
                        {c.cornerIdx === cornerRes.minCorner.cornerIdx && ' (MIN)'}
                        {c.cornerIdx === cornerRes.maxCorner.cornerIdx && ' (MAX)'}
                      </td>
                      <td>
                        {c.isPass ? (
                          <span className="pill pill-green">PASS</span>
                        ) : (
                          <span className="pill pill-red">FAIL</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </details>
      </div>

      {/* 多方案 PK 比較器 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">多方案並排 PK 比較器（最多 4 組，含 95% Wilson CI 重疊檢定）</h3>
          <button type="button" className="btn btn-sm btn-primary" onClick={pinCurrentToPk}>
            + 將目前左側配置加入 PK
          </button>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>方案名稱</th>
                <th>資料來源 (N / Seed)</th>
                <th>BOM (NT$)</th>
                <th>相對全 ±1% 省料</th>
                <th>良率 (95% Wilson CI)</th>
                <th>整板良品成本</th>
                <th>32 頂點保證</th>
                <th>CI 重疊（保守參考）</th>
                <th>操作</th>
              </tr>
            </thead>
            <tbody className="mono">
              {pkRows.map((row) => {
                const isBest = bestPkRow?.slot.id === row.slot.id;
                const overlapsChamp =
                  bestPkRow && !isBest ? ciOverlaps(row.wilson, bestPkRow.wilson) : false;
                return (
                  <tr key={row.slot.id} className={isBest ? 'row-highlight' : ''}>
                    <td>
                      <strong>{row.slot.label}</strong>
                    </td>
                    <td style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                      {row.sourceLabel}
                    </td>
                    <td>{row.bom !== null ? `$${row.bom.toFixed(2)}` : '自訂'}</td>
                    <td>{row.savePct !== null ? `${row.savePct.toFixed(1)}%` : '—'}</td>
                    <td>
                      {row.wilson.yieldPct.toFixed(2)}% [{row.wilson.lowPct.toFixed(2)},{' '}
                      {row.wilson.highPct.toFixed(2)}]
                    </td>
                    <td>
                      <strong>{row.effCost !== null ? `$${row.effCost.toFixed(2)}` : '—'}</strong>
                    </td>
                    <td>
                      {row.corners.isZeroDefectGuaranteed ? (
                        <span className="pill pill-green">100% 保證</span>
                      ) : (
                        <span className="pill pill-muted">否</span>
                      )}
                    </td>
                    <td>
                      {isBest ? (
                        <span className="pill pill-green">PK 冠軍</span>
                      ) : overlapsChamp ? (
                        <span className="pill pill-amber">CI 重疊</span>
                      ) : (
                        <span className="pill pill-muted">CI 不重疊</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => loadPkSlot(row.slot.id)}
                        >
                          載入
                        </button>
                        {pkRows.length > 1 && (
                          <button
                            type="button"
                            className="btn btn-sm"
                            onClick={() => removePkSlot(row.slot.id)}
                          >
                            移除
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
