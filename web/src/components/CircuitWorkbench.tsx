import { useMemo } from 'react';
import { DEFAULT_CIRCUIT, analyzeSensitivity, solveNominal } from '../engine/kvl';
import {
  DEFAULT_GRADE_PRICE,
  bomOfGrades,
  formatGradesLabel,
  gradesToTol,
} from '../engine/pareto';
import { FIXED_SEED } from '../engine/rng';
import type { GradeIdx, Grades5, Vec5 } from '../engine/types';
import {
  BASELINE_CIRCUIT_HASH,
  computeCircuitHash,
  useSimStore,
} from '../state/useSimStore';

const PRESETS: { label: string; grades: Grades5 }[] = [
  { label: '冠軍 1/1/1/5/5', grades: [2, 2, 2, 1, 1] },
  { label: '零缺陷 1/1/1/1/5', grades: [2, 2, 2, 2, 1] },
  { label: '≥95% 1/1/1/5/10', grades: [2, 2, 2, 1, 0] },
  { label: '全 ±1%', grades: [2, 2, 2, 2, 2] },
  { label: '全 ±5%', grades: [1, 1, 1, 1, 1] },
  { label: '全 ±10%', grades: [0, 0, 0, 0, 0] },
];

function heatColor(sharePct: number, enabled: boolean): string {
  if (!enabled) return '#0284c7';
  if (sharePct >= 35) return '#dc2626';
  if (sharePct >= 22) return '#ea580c';
  if (sharePct >= 12) return '#d97706';
  if (sharePct >= 5) return '#0284c7';
  return '#059669';
}

function distLabel(dist: string, truncate: boolean): string {
  if (dist === 'uniform') return '均勻分佈';
  const base = dist === 'gaussian_3sigma' ? '常態(σ=tol/3)' : '變異數匹配常態(σ=tol/√3)';
  return truncate ? `${base}·拒絕截斷` : `${base}·未截斷`;
}

export function CircuitWorkbench() {
  const grades = useSimStore((s) => s.grades);
  const customUniformTolPct = useSimStore((s) => s.customUniformTolPct);
  const circuit = useSimStore((s) => s.circuit);
  const distribution = useSimStore((s) => s.distribution);
  const truncate = useSimStore((s) => s.truncate);
  const seed = useSimStore((s) => s.seed);
  const fixedCost = useSimStore((s) => s.fixedCost);
  const unitPrices = useSimStore((s) => s.unitPrices);
  const simSummary = useSimStore((s) => s.simSummary);
  const simStatus = useSimStore((s) => s.simStatus);
  const simParamsHash = useSimStore((s) => s.simParamsHash);
  const simResultHash = useSimStore((s) => s.simResultHash);
  const simResultMeta = useSimStore((s) => s.simResultMeta);
  const simError = useSimStore((s) => s.simError);
  const showHeatmap = useSimStore((s) => s.showHeatmap);
  const heatmapWeighted = useSimStore((s) => s.heatmapWeighted);

  const setResistorGrade = useSimStore((s) => s.setResistorGrade);
  const setAllGrades = useSimStore((s) => s.setAllGrades);
  const setCustomUniformTol = useSimStore((s) => s.setCustomUniformTol);
  const setCircuit = useSimStore((s) => s.setCircuit);
  const setSeed = useSimStore((s) => s.setSeed);
  const randomizeSeed = useSimStore((s) => s.randomizeSeed);
  const resetToBaseline = useSimStore((s) => s.resetToBaseline);
  const setShowHeatmap = useSimStore((s) => s.setShowHeatmap);
  const setHeatmapWeighted = useSimStore((s) => s.setHeatmapWeighted);
  const pinCurrentToPk = useSimStore((s) => s.pinCurrentToPk);
  const setCodeDrawerKey = useSimStore((s) => s.setCodeDrawerKey);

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
  const sens = useMemo(
    () => analyzeSensitivity(circuit, tolPct, distribution, truncate),
    [circuit, tolPct, distribution, truncate]
  );

  const circuitHash = computeCircuitHash(circuit, distribution, truncate);
  const isBaseline =
    circuitHash === BASELINE_CIRCUIT_HASH &&
    seed === FIXED_SEED &&
    customUniformTolPct === null &&
    Math.abs(fixedCost - 20) < 1e-6 &&
    unitPrices.every((p, idx) => Math.abs(p - DEFAULT_GRADE_PRICE[idx]) < 1e-6) &&
    circuit.rNom.every((r, idx) => Math.abs(r - DEFAULT_CIRCUIT.rNom[idx]) < 1e-6);

  const isResultFresh = simSummary !== null && simResultHash === simParamsHash;
  const bom = customUniformTolPct !== null ? null : bomOfGrades(grades, unitPrices);
  const yieldPct = isResultFresh && simSummary ? simSummary.wilson.yieldPct : null;
  const effCost =
    bom !== null && yieldPct !== null && yieldPct > 0
      ? (fixedCost + bom) / (yieldPct / 100.0)
      : null;

  const live =
    isResultFresh && simStatus === 'running' && simSummary?.lastTrial ? simSummary.lastTrial : null;
  const displayI1 = live ? live.i1mA : nom.i1mA;
  const displayI2 = live ? live.i2mA : nom.i2mA;
  const displayI3 = live ? live.i3mA : nom.i3mA;
  const i2Pass = live ? live.isPass : true;

  const currentKey = customUniformTolPct === null ? grades.join('') : '';

  const shares = sens.map((item) =>
    heatmapWeighted ? item.weightedVarSharePct : item.equalTolVarSharePct
  );

  return (
    <section className="left-pane" aria-label="互動三網目電路工作台">
      <div className="card">
        {/* 預設方案列（僅此一處，不與頂欄重複） */}
        <div className="card-header" style={{ marginBottom: 8 }}>
          <h2 className="card-title">模組 A · 互動三網目電路工作台</h2>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className="btn btn-sm"
              onClick={pinCurrentToPk}
              title="將目前配置加入分頁 3 方案 PK"
            >
              + 加入 PK
            </button>
            <button
              type="button"
              className={`btn btn-sm ${!isBaseline ? 'btn-amber' : ''}`}
              disabled={isBaseline}
              onClick={resetToBaseline}
            >
              還原報告基準
            </button>
          </div>
        </div>

        <div className="preset-strip" role="group" aria-label="預設公差方案">
          {PRESETS.map((p) => {
            const active = p.grades.join('') === currentKey;
            return (
              <button
                key={p.label}
                type="button"
                className={`btn btn-sm ${active ? 'btn-active' : ''}`}
                onClick={() => setAllGrades(p.grades, true)}
              >
                {p.label}
              </button>
            );
          })}
        </div>

        {/* 互動 SVG 三網目雙電源電路圖 */}
        <div style={{ marginTop: 10 }}>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 4,
              fontSize: 12,
              gap: 8,
              flexWrap: 'wrap',
            }}
          >
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 5, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={showHeatmap}
                onChange={(e) => setShowHeatmap(e.target.checked)}
              />
              <span>靈敏度熱力著色</span>
            </label>
            {showHeatmap && (
              <button
                type="button"
                className="btn btn-sm"
                style={{ padding: '2px 7px', fontSize: 11 }}
                onClick={() => setHeatmapWeighted(!heatmapWeighted)}
                title="線性化變異數貢獻近似：可切換等公差結構敏感度（簡報定義）或當前混搭加權佔比"
              >
                {heatmapWeighted ? '目前：當前混搭加權佔比' : '目前：等公差結構敏感度'}
              </button>
            )}
          </div>

          <svg
            viewBox="0 0 540 230"
            width="100%"
            role="img"
            aria-label="三網目雙電源直流電路拓撲圖，包含 V1、V2 與 R1 至 R5 電阻"
            style={{
              background: 'var(--bg-subtle)',
              borderRadius: 10,
              border: '1px solid var(--border-subtle)',
              display: 'block',
            }}
          >
            {/* 導線骨架 */}
            <g stroke="var(--text-secondary)" strokeWidth="2.4" fill="none">
              {/* 頂部主幹線 */}
              <line x1="60" y1="48" x2="105" y2="48" />
              <line x1="165" y1="48" x2="240" y2="48" />
              <line x1="300" y1="48" x2="375" y2="48" />
              <line x1="435" y1="48" x2="480" y2="48" />
              {/* 底部共地線 */}
              <line x1="60" y1="186" x2="480" y2="186" />
              {/* 左 V1 支路 */}
              <line x1="60" y1="48" x2="60" y2="95" />
              <line x1="60" y1="139" x2="60" y2="186" />
              {/* R2 共用支路 */}
              <line x1="202" y1="48" x2="202" y2="88" />
              <line x1="202" y1="146" x2="202" y2="186" />
              {/* R4 共用支路 */}
              <line x1="338" y1="48" x2="338" y2="88" />
              <line x1="338" y1="146" x2="338" y2="186" />
              {/* 右 V2 支路 */}
              <line x1="480" y1="48" x2="480" y2="95" />
              <line x1="480" y1="139" x2="480" y2="186" />
            </g>

            {/* 節點圓點 */}
            <g fill="var(--text-primary)">
              <circle cx="202" cy="48" r="3.5" />
              <circle cx="338" cy="48" r="3.5" />
              <circle cx="202" cy="186" r="3.5" />
              <circle cx="338" cy="186" r="3.5" />
            </g>

            {/* 電壓源 V1 & V2 */}
            <g>
              <circle cx="60" cy="117" r="22" fill="var(--bg-surface)" stroke="var(--brand-navy)" strokeWidth="2.4" />
              <text x="60" y="112" textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--brand-navy)">+</text>
              <text x="60" y="129" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--brand-navy)">−</text>
              <text x="20" y="113" textAnchor="middle" fontSize="12" fontWeight="800" fill="var(--text-primary)">V1</text>
              <text x="20" y="128" textAnchor="middle" fontSize="11" className="mono" fill="var(--text-muted)">
                {circuit.v1}V
              </text>

              <circle cx="480" cy="117" r="22" fill="var(--bg-surface)" stroke="var(--brand-navy)" strokeWidth="2.4" />
              <text x="480" y="112" textAnchor="middle" fontSize="12" fontWeight="700" fill="var(--brand-navy)">+</text>
              <text x="480" y="129" textAnchor="middle" fontSize="13" fontWeight="700" fill="var(--brand-navy)">−</text>
              <text x="518" y="113" textAnchor="middle" fontSize="12" fontWeight="800" fill="var(--text-primary)">V2</text>
              <text x="518" y="128" textAnchor="middle" fontSize="11" className="mono" fill="var(--text-muted)">
                {circuit.v2}V
              </text>
            </g>

            {/* 5 顆電阻矩形（依靈敏度熱力著色） */}
            {/* R1 (橫) */}
            <g>
              <rect x="105" y="36" width="60" height="24" rx="5" fill={heatColor(shares[0], showHeatmap)} />
              <text x="135" y="52" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#fff">
                R1 ±{tolPct[0]}%
              </text>
              <text x="135" y="27" textAnchor="middle" fontSize="10.5" className="mono" fill="var(--text-secondary)">
                {circuit.rNom[0]}Ω ({shares[0].toFixed(1)}%)
              </text>
            </g>

            {/* R2 (直) */}
            <g>
              <rect x="184" y="88" width="36" height="58" rx="5" fill={heatColor(shares[1], showHeatmap)} />
              <text x="202" y="112" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff">R2</text>
              <text x="202" y="126" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">±{tolPct[1]}%</text>
              <text x="202" y="139" textAnchor="middle" fontSize="9.5" fill="#fff">{shares[1].toFixed(0)}%</text>
            </g>

            {/* R3 (橫 - 目標負載支路) */}
            <g>
              <rect x="240" y="36" width="60" height="24" rx="5" fill={heatColor(shares[2], showHeatmap)} />
              <text x="270" y="52" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#fff">
                R3 ±{tolPct[2]}%
              </text>
              <text x="270" y="27" textAnchor="middle" fontSize="10.5" className="mono" fill="var(--text-secondary)">
                {circuit.rNom[2]}Ω ({shares[2].toFixed(1)}%)
              </text>
            </g>

            {/* R4 (直) */}
            <g>
              <rect x="320" y="88" width="36" height="58" rx="5" fill={heatColor(shares[3], showHeatmap)} />
              <text x="338" y="112" textAnchor="middle" fontSize="11" fontWeight="800" fill="#fff">R4</text>
              <text x="338" y="126" textAnchor="middle" fontSize="10" fontWeight="700" fill="#fff">±{tolPct[3]}%</text>
              <text x="338" y="139" textAnchor="middle" fontSize="9.5" fill="#fff">{shares[3].toFixed(0)}%</text>
            </g>

            {/* R5 (橫) */}
            <g>
              <rect x="375" y="36" width="60" height="24" rx="5" fill={heatColor(shares[4], showHeatmap)} />
              <text x="405" y="52" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#fff">
                R5 ±{tolPct[4]}%
              </text>
              <text x="405" y="27" textAnchor="middle" fontSize="10.5" className="mono" fill="var(--text-secondary)">
                {circuit.rNom[4]}Ω ({shares[4].toFixed(1)}%)
              </text>
            </g>

            {/* 網目電流讀值 i1, i2 (目標), i3 */}
            <g fontSize="11.5" className="mono">
              <text x="132" y="116" textAnchor="middle" fontWeight="700" fill="var(--text-secondary)">i1 ↻</text>
              <text x="132" y="132" textAnchor="middle" fill="var(--text-muted)">
                {displayI1.toFixed(2)} mA
              </text>

              <rect
                x="227"
                y="94"
                width="86"
                height="48"
                rx="8"
                fill={i2Pass ? 'var(--brand-green-soft)' : 'var(--brand-red-soft)'}
                stroke={i2Pass ? 'var(--brand-green)' : 'var(--brand-red)'}
                strokeWidth="1.6"
              />
              <text
                x="270"
                y="112"
                textAnchor="middle"
                fontWeight="800"
                fill={i2Pass ? 'var(--brand-green)' : 'var(--brand-red)'}
              >
                目標 i2 ↻
              </text>
              <text
                x="270"
                y="130"
                textAnchor="middle"
                fontWeight="800"
                fill={i2Pass ? 'var(--brand-green)' : 'var(--brand-red)'}
              >
                {displayI2.toFixed(3)} mA
              </text>

              <text x="408" y="116" textAnchor="middle" fontWeight="700" fill="var(--text-secondary)">i3 ↻</text>
              <text x="408" y="132" textAnchor="middle" fill="var(--text-muted)">
                {displayI3.toFixed(2)} mA
              </text>
            </g>

            {/* 標稱電流與規格帶資訊嵌入電路底緣 */}
            <text x="270" y="212" textAnchor="middle" fontSize="11.5" className="mono" fill="var(--text-secondary)">
              {nom.isValidSpec
                ? `標稱 i2 = ${nom.i2mA.toFixed(4)} mA ｜ 規格 ±${circuit.specTolPct}% [${nom.specLowmA.toFixed(3)}, ${nom.specHighmA.toFixed(3)}] mA`
                : '⚠ 標稱 i2 趨近於零，請調整電壓源 V1 / V2'}
            </text>
          </svg>

          {/* 每顆電阻獨立三段式實體按鈕（防誤觸＋鍵盤友善） */}
          <div className="resistor-controls-grid" role="group" aria-label="個別電阻公差等級選擇">
            {([0, 1, 2, 3, 4] as const).map((idx) => (
              <div key={idx} className="resistor-col">
                <div style={{ fontSize: 12, fontWeight: 800 }}>
                  R{idx + 1}{' '}
                  <span className="mono" style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                    {shares[idx].toFixed(1)}%
                  </span>
                </div>
                <div className="seg-group">
                  {([2, 1, 0] as GradeIdx[]).map((g) => {
                    const label = g === 2 ? '1%' : g === 1 ? '5%' : '10%';
                    const pressed = customUniformTolPct === null && grades[idx] === g;
                    return (
                      <button
                        key={g}
                        type="button"
                        className="seg-btn"
                        data-grade={g}
                        aria-pressed={pressed}
                        aria-label={`設定 R${idx + 1} 公差為 ±${label}`}
                        title={`單價 NT$${unitPrices[g].toFixed(2)}`}
                        onClick={() => setResistorGrade(idx, g)}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 4 }}>
            註：百分比為線性化變異數貢獻近似（點擊上方按鈕可切等公差結構 vs. 當前混搭加權）。
          </div>
        </div>

        {/* 精簡 3 張核心 KPI 卡 */}
        <div className="kpi-grid-3" style={{ marginTop: 12 }}>
          <div className="kpi-box">
            <span className="kpi-label">良率 Yield (95% Wilson CI)</span>
            <span
              className="kpi-value mono"
              style={{
                color:
                  yieldPct !== null && yieldPct >= 95
                    ? 'var(--brand-green)'
                    : yieldPct !== null && yieldPct < 80
                      ? 'var(--brand-red)'
                      : 'var(--text-primary)',
              }}
            >
              {isResultFresh && simSummary ? `${simSummary.wilson.yieldPct.toFixed(2)}%` : '計算中…'}
            </span>
            <span className="kpi-sub mono">
              {isResultFresh && simSummary
                ? `[${simSummary.wilson.lowPct.toFixed(2)}%, ${simSummary.wilson.highPct.toFixed(2)}%] · 失敗 ${simSummary.failCount.toLocaleString()}/${simSummary.trials.toLocaleString()}`
                : '等待新條件模擬結果…'}
            </span>
          </div>

          <div className="kpi-box">
            <span className="kpi-label">5 顆電阻料錢 BOM</span>
            <span className="kpi-value mono">
              {bom !== null ? `NT$${bom.toFixed(2)}` : '自訂公差'}
            </span>
            <span className="kpi-sub mono">
              {bom !== null
                ? `配置 ${formatGradesLabel(grades)}（省 ${(((5 * unitPrices[2] - bom) / (5 * unitPrices[2])) * 100).toFixed(1)}%）`
                : `Mode 3 等公差 ±${customUniformTolPct}%`}
            </span>
          </div>

          <div className="kpi-box">
            <span className="kpi-label">整板良品總成本</span>
            <span className="kpi-value mono" style={{ color: 'var(--brand-blue)' }}>
              {effCost !== null ? `NT$${effCost.toFixed(2)}` : '—'}
            </span>
            <span className="kpi-sub mono">
              (F=NT${fixedCost} + BOM) / Yield
            </span>
          </div>
        </div>

        {/* 低失敗樣本或 Worker 異常警示 */}
        {simError && (
          <div className="callout callout-warn" style={{ marginTop: 8 }}>
            ⚠ 模擬引擎提示：{simError}
          </div>
        )}
        {isResultFresh && simSummary && simSummary.failCount > 0 && simSummary.failCount < 30 && (
          <div className="callout callout-warn" style={{ marginTop: 8 }}>
            ⚠ 目前僅觀察到 <strong className="mono">{simSummary.failCount}</strong> 次失敗（&lt; 30），高良率區間之抽樣排名具波動，建議以{' '}
            <code className="mono">N = 200,000</code> 確認。
          </div>
        )}

        {/* 強制來源標籤（嚴格讀取 simResultMeta，絕不替舊結果背書） */}
        <div className="provenance-line" style={{ marginTop: 8 }}>
          <span className="mono">
            {isResultFresh && simResultMeta
              ? `來源：${simResultMeta.isBaseline ? '報告基準' : '自訂條件'} · ${distLabel(simResultMeta.distribution, simResultMeta.truncate)} · N=${simResultMeta.trials.toLocaleString()} · seed ${simResultMeta.seed}`
              : '正在依新條件重新計算模擬結果…'}
          </span>
          <button
            type="button"
            className="btn btn-sm"
            style={{ padding: '2px 7px', fontSize: 11 }}
            onClick={() => setCodeDrawerKey('kvl')}
          >
            &lt;/&gt; C 求解對照
          </button>
        </div>

        {/* 預設折疊：進階電路參數抽屜 */}
        <details className="drawer" style={{ marginTop: 10 }}>
          <summary>進階電路與種子參數（R1~R5 / V1, V2 / 規格 / Mode 3 / Seed）</summary>
          <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                標稱電阻 R1～R5（Ω，範圍 1 ～ 1,000,000）
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 6 }}>
                {circuit.rNom.map((r, i) => (
                  <label key={i} style={{ fontSize: 11, display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <span>R{i + 1}</span>
                    <input
                      type="number"
                      min={1}
                      max={1000000}
                      step={10}
                      value={r}
                      onChange={(e) => {
                        const v = Math.max(1, Math.min(1e6, Number(e.target.value) || 1));
                        const next = [...circuit.rNom] as Vec5;
                        next[i] = v;
                        setCircuit({ rNom: next });
                      }}
                      style={{
                        width: '100%',
                        padding: '4px 6px',
                        borderRadius: 5,
                        border: '1px solid var(--border-color)',
                        background: 'var(--bg-surface)',
                      }}
                    />
                  </label>
                ))}
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 8 }}>
              <label style={{ fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>電源 V1 (V)</span>
                <input
                  type="number"
                  min={-100}
                  max={100}
                  step={0.5}
                  value={circuit.v1}
                  onChange={(e) =>
                    setCircuit({ v1: Math.max(-100, Math.min(100, Number(e.target.value) || 0)) })
                  }
                  style={{ padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}
                />
              </label>
              <label style={{ fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>電源 V2 (V)</span>
                <input
                  type="number"
                  min={-100}
                  max={100}
                  step={0.5}
                  value={circuit.v2}
                  onChange={(e) =>
                    setCircuit({ v2: Math.max(-100, Math.min(100, Number(e.target.value) || 0)) })
                  }
                  style={{ padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}
                />
              </label>
              <label style={{ fontSize: 11.5, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>合格規格 (±%)</span>
                <input
                  type="number"
                  min={0.1}
                  max={50}
                  step={0.5}
                  value={circuit.specTolPct}
                  onChange={(e) =>
                    setCircuit({
                      specTolPct: Math.max(0.1, Math.min(50, Number(e.target.value) || 3)),
                    })
                  }
                  style={{ padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}
                />
              </label>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                <span>亂數種子 (uint32)：</span>
                <input
                  type="number"
                  min={0}
                  max={4294967295}
                  value={seed}
                  onChange={(e) => setSeed(Number(e.target.value) || 0)}
                  className="mono"
                  style={{ width: 110, padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}
                />
              </label>
              <button type="button" className="btn btn-sm" onClick={randomizeSeed}>
                隨機新種子
              </button>
              <button type="button" className="btn btn-sm" onClick={() => setSeed(FIXED_SEED)}>
                固定 202612
              </button>
            </div>

            <div style={{ borderTop: '1px solid var(--border-subtle)', paddingTop: 8 }}>
              <label style={{ fontSize: 12, display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <input
                  type="checkbox"
                  checked={customUniformTolPct !== null}
                  onChange={(e) => setCustomUniformTol(e.target.checked ? 20 : null)}
                />
                <span>啟用 Mode 3 自訂等公差模擬（0.5%～45%，不計入 243 商用分級）</span>
              </label>
              {customUniformTolPct !== null && (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginTop: 6 }}>
                  <input
                    type="range"
                    min={0.5}
                    max={45}
                    step={0.5}
                    value={customUniformTolPct}
                    onChange={(e) => setCustomUniformTol(Number(e.target.value))}
                    style={{ flex: 1 }}
                  />
                  <span className="mono" style={{ fontWeight: 700 }}>
                    ±{customUniformTolPct.toFixed(1)}%
                  </span>
                </div>
              )}
            </div>
          </div>
        </details>
      </div>
    </section>
  );
}
