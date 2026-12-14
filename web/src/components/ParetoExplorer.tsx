import { useEffect, useMemo, useRef, useState } from 'react';
import { analyzeCorners } from '../engine/corners';
import {
  DEFAULT_GRADE_PRICE,
  computeAnalyticalEnvelope,
  evaluateParetoCosts,
  gradesToIndex,
  gradesToTol,
} from '../engine/pareto';
import type { EvaluatedComb } from '../engine/types';
import { computeCircuitHash, useSimStore } from '../state/useSimStore';
import { exportCanvasPng } from '../utils/exportFiles';

const SEGMENT_COLORS = ['#059669', '#0284c7', '#7c3aed', '#d97706', '#0f294a', '#dc2626'];

export function ParetoExplorer() {
  const theme = useSimStore((s) => s.theme);
  const grades = useSimStore((s) => s.grades);
  const customUniformTolPct = useSimStore((s) => s.customUniformTolPct);
  const circuit = useSimStore((s) => s.circuit);
  const distribution = useSimStore((s) => s.distribution);
  const truncate = useSimStore((s) => s.truncate);
  const fixedCost = useSimStore((s) => s.fixedCost);
  const unitPrices = useSimStore((s) => s.unitPrices);
  const yieldThresholdPct = useSimStore((s) => s.yieldThresholdPct);

  const sweepEntries = useSimStore((s) => s.sweepEntries);
  const sweepCircuitHash = useSimStore((s) => s.sweepCircuitHash);
  const sweepTrials = useSimStore((s) => s.sweepTrials);
  const sweepSeed = useSimStore((s) => s.sweepSeed);
  const sweepRunning = useSimStore((s) => s.sweepRunning);
  const sweepProgress = useSimStore((s) => s.sweepProgress);

  const setFixedCost = useSimStore((s) => s.setFixedCost);
  const setUnitPrices = useSimStore((s) => s.setUnitPrices);
  const setYieldThresholdPct = useSimStore((s) => s.setYieldThresholdPct);
  const setAllGrades = useSimStore((s) => s.setAllGrades);
  const startParetoResweep = useSimStore((s) => s.startParetoResweep);
  const cancelParetoResweep = useSimStore((s) => s.cancelParetoResweep);
  const setCodeDrawerKey = useSimStore((s) => s.setCodeDrawerKey);

  const [yMode, setYMode] = useState<'yield' | 'effCost'>('yield');
  const [showErrorBars, setShowErrorBars] = useState(false);
  const [tableScope, setTableScope] = useState<'front' | 'all'>('front');
  const [clusterPoints, setClusterPoints] = useState<EvaluatedComb[]>([]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const pointCoordsRef = useRef<{ x: number; y: number; entry: EvaluatedComb }[]>([]);

  const currentCircuitHash = computeCircuitHash(circuit, distribution, truncate);
  const isStale = sweepCircuitHash !== currentCircuitHash;

  const evaluated = useMemo(
    () => evaluateParetoCosts(sweepEntries, fixedCost, unitPrices, yieldThresholdPct),
    [sweepEntries, fixedCost, unitPrices, yieldThresholdPct]
  );

  // 檢查 100% 良率候選是否具備硬邊界解析零缺陷保證（供 Delta Method SE 判定）
  const cornerGuaranteedSet = useMemo(() => {
    const set = new Set<number>();
    for (const idx of evaluated.frontierIndices) {
      const e = evaluated.entries[idx];
      if (e.passCount === e.trials) {
        const c = analyzeCorners(circuit, gradesToTol(e.grades), distribution, truncate);
        if (c.isZeroDefectGuaranteed) set.add(idx);
      }
    }
    return set;
  }, [evaluated, circuit, distribution, truncate]);

  const envelope = useMemo(
    () => computeAnalyticalEnvelope(sweepEntries, unitPrices, 0, 500, cornerGuaranteedSet),
    [sweepEntries, unitPrices, cornerGuaranteedSet]
  );

  const selectedIndex = customUniformTolPct === null ? gradesToIndex(grades) : -1;
  const bestTotal = evaluated.entries[evaluated.bestTotalIdx];
  const bestThreshold =
    evaluated.bestThresholdIdx >= 0 ? evaluated.entries[evaluated.bestThresholdIdx] : null;

  // 繪製 243 組合互動柏拉圖 Canvas
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(rect.width);
      const h = 320;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const isDark = theme === 'dark';
      const bg = isDark ? '#111c30' : '#ffffff';
      const grid = isDark ? '#1e293b' : '#e2e8f0';
      const muted = isDark ? '#94a3b8' : '#64748b';
      const frontColor = isDark ? '#38bdf8' : '#0f294a';
      const domColor = isDark ? 'rgba(148,163,184,0.45)' : 'rgba(148,163,184,0.65)';

      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { l: 54, r: 20, t: 20, b: 38 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;

      const boms = evaluated.entries.map((e) => e.bom);
      const xMin = Math.max(0, Math.min(...boms) - 0.3);
      const xMax = Math.max(...boms) + 0.3;

      let yMin = 18;
      let yMax = 105;
      if (yMode === 'effCost') {
        const finiteCosts = evaluated.entries
          .map((e) => e.effTotal)
          .filter((v) => v < 1e8);
        const minC = Math.min(...finiteCosts);
        const maxC = Math.min(Math.max(...finiteCosts), minC * 2.8);
        yMin = Math.max(0, Math.floor(minC * 0.9));
        yMax = Math.ceil(maxC * 1.05);
      }

      const xMap = (x: number) => pad.l + ((x - xMin) / Math.max(0.1, xMax - xMin)) * pw;
      const yMap = (y: number) => pad.t + ph - ((y - yMin) / Math.max(0.1, yMax - yMin)) * ph;

      // 格線
      ctx.strokeStyle = grid;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const yy = pad.t + (ph * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.l, yy);
        ctx.lineTo(w - pad.r, yy);
        ctx.stroke();
        const yv = yMax - ((yMax - yMin) * i) / 4;
        ctx.fillStyle = muted;
        ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(yMode === 'yield' ? `${yv.toFixed(0)}%` : `$${yv.toFixed(0)}`, pad.l - 6, yy + 4);
      }

      // 良率門檻水平線
      if (yMode === 'yield') {
        ctx.strokeStyle = '#ea580c';
        ctx.lineWidth = 1.4;
        ctx.setLineDash([5, 4]);
        const ty = yMap(yieldThresholdPct);
        if (ty >= pad.t && ty <= pad.t + ph) {
          ctx.beginPath();
          ctx.moveTo(pad.l, ty);
          ctx.lineTo(w - pad.r, ty);
          ctx.stroke();
          ctx.fillStyle = '#ea580c';
          ctx.textAlign = 'right';
          ctx.fillText(`門檻 ${yieldThresholdPct}%`, w - pad.r - 4, ty - 4);
        }
        ctx.setLineDash([]);
      }

      const coords: { x: number; y: number; entry: EvaluatedComb }[] = [];

      // 繪製被支配灰點
      for (const e of evaluated.entries) {
        const yVal = yMode === 'yield' ? e.yieldPct : e.effTotal;
        if (yVal > yMax * 1.05) continue;
        const xx = xMap(e.bom);
        const yy = yMap(yVal);
        coords.push({ x: xx, y: yy, entry: e });
        if (!e.isPareto) {
          ctx.fillStyle = domColor;
          ctx.beginPath();
          ctx.arc(xx, yy, 3.2, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // 繪製柏拉圖前緣折線
      ctx.strokeStyle = frontColor;
      ctx.lineWidth = 2.4;
      ctx.beginPath();
      evaluated.frontierIndices.forEach((idx, i) => {
        const e = evaluated.entries[idx];
        const yVal = yMode === 'yield' ? e.yieldPct : e.effTotal;
        const xx = xMap(e.bom);
        const yy = yMap(yVal);
        if (i === 0) ctx.moveTo(xx, yy);
        else ctx.lineTo(xx, yy);
      });
      ctx.stroke();

      // 前緣點與選配 Wilson 誤差棒
      for (const idx of evaluated.frontierIndices) {
        const e = evaluated.entries[idx];
        const yVal = yMode === 'yield' ? e.yieldPct : e.effTotal;
        const xx = xMap(e.bom);
        const yy = yMap(yVal);

        if (showErrorBars && yMode === 'yield') {
          ctx.strokeStyle = frontColor;
          ctx.lineWidth = 1.4;
          const yLow = yMap(e.wilson.lowPct);
          const yHigh = yMap(e.wilson.highPct);
          ctx.beginPath();
          ctx.moveTo(xx, yLow);
          ctx.lineTo(xx, yHigh);
          ctx.stroke();
        }

        ctx.fillStyle = frontColor;
        ctx.beginPath();
        ctx.arc(xx, yy, 4.4, 0, Math.PI * 2);
        ctx.fill();
      }

      // 標註總成本冠軍（綠方塊）
      if (bestTotal) {
        const bx = xMap(bestTotal.bom);
        const by = yMap(yMode === 'yield' ? bestTotal.yieldPct : bestTotal.effTotal);
        ctx.fillStyle = '#059669';
        ctx.fillRect(bx - 6.5, by - 6.5, 13, 13);
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 1.5;
        ctx.strokeRect(bx - 6.5, by - 6.5, 13, 13);
      }

      // 標註門檻最省料（紅三角）
      if (bestThreshold) {
        const tx = xMap(bestThreshold.bom);
        const ty = yMap(yMode === 'yield' ? bestThreshold.yieldPct : bestThreshold.effTotal);
        ctx.fillStyle = '#dc2626';
        ctx.beginPath();
        ctx.moveTo(tx, ty - 8);
        ctx.lineTo(tx - 7, ty + 5.5);
        ctx.lineTo(tx + 7, ty + 5.5);
        ctx.closePath();
        ctx.fill();
      }

      // 標註左側電路目前選中組合（金色光環）
      if (selectedIndex >= 0) {
        const sel = evaluated.entries[selectedIndex];
        if (sel) {
          const sx = xMap(sel.bom);
          const sy = yMap(yMode === 'yield' ? sel.yieldPct : sel.effTotal);
          ctx.strokeStyle = '#f59e0b';
          ctx.lineWidth = 3;
          ctx.beginPath();
          ctx.arc(sx, sy, 9.5, 0, Math.PI * 2);
          ctx.stroke();
        }
      }

      // X 軸標籤
      ctx.fillStyle = muted;
      ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (let i = 0; i <= 5; i++) {
        const xv = xMin + ((xMax - xMin) * i) / 5;
        ctx.fillText(`NT$${xv.toFixed(1)}`, xMap(xv), h - 12);
      }

      pointCoordsRef.current = coords;
    };

    draw();
    let rafId = 0;
    const ro = new ResizeObserver(() => {
      cancelAnimationFrame(rafId);
      rafId = requestAnimationFrame(draw);
    });
    ro.observe(canvas.parentElement ?? canvas);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [evaluated, theme, yMode, yieldThresholdPct, showErrorBars, selectedIndex, bestTotal, bestThreshold]);

  const findClusterAt = (clientX: number, clientY: number): EvaluatedComb[] => {
    const canvas = canvasRef.current;
    if (!canvas) return [];
    const rect = canvas.getBoundingClientRect();
    const mx = clientX - rect.left;
    const my = clientY - rect.top;

    const hits = pointCoordsRef.current
      .map((p) => ({ entry: p.entry, dist: Math.hypot(p.x - mx, p.y - my) }))
      .filter((h) => h.dist <= 13)
      .sort((a, b) => a.dist - b.dist);

    return hits.slice(0, 6).map((h) => h.entry);
  };

  const winnerColorMap = useMemo(() => {
    const map = new Map<string, string>();
    let cIdx = 0;
    for (const seg of envelope.segments) {
      if (!map.has(seg.winnerLabel)) {
        map.set(seg.winnerLabel, SEGMENT_COLORS[cIdx % SEGMENT_COLORS.length]);
        cIdx++;
      }
    }
    return map;
  }, [envelope.segments]);

  const tableRows = useMemo(() => {
    if (tableScope === 'front') {
      return evaluated.frontierIndices.map((idx) => evaluated.entries[idx]);
    }
    return [...evaluated.entries].sort((a, b) => a.effTotal - b.effTotal);
  }, [evaluated, tableScope]);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 過期警示與背景重掃橫幅 */}
      {isStale && (
        <div className="callout callout-warn" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div>
            <strong>⚠ 柏拉圖快取過期：</strong>目前顯示的 243 組合良率屬於先前電路條件（N={sweepTrials.toLocaleString()}, seed {sweepSeed}）。
          </div>
          {!sweepRunning ? (
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => startParetoResweep(10000)}
              >
                極速重掃 243 組 (N=10k)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => startParetoResweep(50000)}
              >
                標準重掃 243 組 (N=50k)
              </button>
            </div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <span className="mono" style={{ fontSize: 12 }}>
                掃描中 {sweepProgress?.completed ?? 0} / {sweepProgress?.total ?? 243}…
              </span>
              <button type="button" className="btn btn-sm" onClick={cancelParetoResweep}>
                取消
              </button>
            </div>
          )}
        </div>
      )}

      {/* 整板良品總成本公式與即時滑桿控制卡 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">即時經濟成本模型與固定成本 F 解析下包絡</h3>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCodeDrawerKey('pareto')}
          >
            &lt;/&gt; 查看 243 窮舉 C 程式碼
          </button>
        </div>

        <div className="callout callout-info" style={{ marginBottom: 10 }}>
          <strong className="mono">EffCost(F) = (F + BOM) / (Yield / 100)</strong> — 假設{' '}
          <code>F</code> 為每片製造投入固定成本（PCB＋焊接＋測試），不合格品<strong>直接報廢不重工（殘值 0）</strong>，良率與成本獨立。拖動{' '}
          <code>F</code> 與單價為純代數重算（&lt; 1 ms，不需重跑蒙地卡羅）。
        </div>

        {/* 固定成本 F 主滑桿 */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <label style={{ fontWeight: 700, fontSize: 13 }}>
            整板固定成本 F：<span className="mono" style={{ color: 'var(--brand-blue)', fontSize: 16 }}>NT${fixedCost}</span>
          </label>
          <input
            type="range"
            min={0}
            max={500}
            step={1}
            value={fixedCost}
            onChange={(e) => setFixedCost(Number(e.target.value))}
            aria-label="調整整板固定成本 F"
            style={{ flex: '1 1 200px' }}
          />
          <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
            {[0, 10, 20, 100, 500].map((v) => (
              <button
                key={v}
                type="button"
                className={`btn btn-sm ${fixedCost === v ? 'btn-active' : ''}`}
                onClick={() => setFixedCost(v)}
              >
                ${v}
              </button>
            ))}
          </div>
        </div>

        {/* 解析下包絡冠軍光譜條（含統計未定灰區） */}
        <div style={{ marginTop: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12, marginBottom: 4, flexWrap: 'wrap', gap: 6 }}>
            <strong>解析下包絡冠軍光譜（F = NT$0 ～ NT$500）</strong>
            <span className="mono" style={{ color: 'var(--brand-green)', fontWeight: 700 }}>
              目前 F=NT${fixedCost} 冠軍：{bestTotal.label}（NT${bestTotal.effTotal.toFixed(2)}/良品）
            </span>
          </div>

          <div
            style={{
              position: 'relative',
              height: 30,
              borderRadius: 7,
              overflow: 'hidden',
              border: '1px solid var(--border-color)',
              background: 'var(--bg-subtle)',
            }}
          >
            {envelope.segments.map((seg, i) => {
              const leftPct = ((seg.fStart - envelope.fMin) / (envelope.fMax - envelope.fMin)) * 100;
              const widthPct = ((seg.fEnd - seg.fStart) / (envelope.fMax - envelope.fMin)) * 100;
              const color = winnerColorMap.get(seg.winnerLabel) ?? '#0284c7';
              return (
                <div
                  key={i}
                  title={`F ∈ [NT$${seg.fStart.toFixed(1)}, NT$${seg.fEnd.toFixed(1)}]：冠軍 ${seg.winnerLabel}`}
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    background: color,
                    color: '#fff',
                    fontSize: 11,
                    fontWeight: 700,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    overflow: 'hidden',
                    whiteSpace: 'nowrap',
                  }}
                >
                  {widthPct > 10 ? seg.winnerLabel : ''}
                </div>
              );
            })}

            {/* 統計無法區分灰區（Delta Method 前兩名差距 < 1.96·SE） */}
            {envelope.indistinguishableBands.map((b, i) => {
              const leftPct = ((b.fStart - envelope.fMin) / (envelope.fMax - envelope.fMin)) * 100;
              const widthPct = Math.max(
                0.8,
                ((b.fEnd - b.fStart) / (envelope.fMax - envelope.fMin)) * 100
              );
              return (
                <div
                  key={`tie-${i}`}
                  title={`統計未定灰區 [NT$${b.fStart.toFixed(1)}, NT$${b.fEnd.toFixed(1)}]：${b.top1Label} 與 ${b.top2Label} 差距小於 1.96·SE`}
                  style={{
                    position: 'absolute',
                    top: 0,
                    bottom: 0,
                    left: `${leftPct}%`,
                    width: `${widthPct}%`,
                    background:
                      'repeating-linear-gradient(45deg, rgba(15,23,42,0.55), rgba(15,23,42,0.55) 4px, rgba(255,255,255,0.45) 4px, rgba(255,255,255,0.45) 8px)',
                  }}
                />
              );
            })}

            {/* 目前 F 垂直游標 */}
            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${(fixedCost / 500) * 100}%`,
                width: 3,
                background: '#facc15',
                boxShadow: '0 0 4px rgba(0,0,0,0.8)',
              }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11, color: 'var(--text-muted)', marginTop: 3 }}>
            <span className="mono">NT$0</span>
            <span>斜紋灰區＝前兩名點估計差距在近似 95% Delta Method 誤差內（假設各組近似獨立）</span>
            <span className="mono">NT$500</span>
          </div>
        </div>

        {/* 預設折疊：進階成本假設（單價與良率門檻） */}
        <details className="drawer" style={{ marginTop: 10 }}>
          <summary>進階成本假設（三種電阻單價 / 零售與批發預設 / 良率門檻線）</summary>
          <div style={{ marginTop: 10, display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setUnitPrices([...DEFAULT_GRADE_PRICE] as [number, number, number])}
              >
                報告零售市價 (0.3 / 0.5 / 1.5)
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => setUnitPrices([0.05, 0.08, 0.25])}
              >
                量產批發價 (0.05 / 0.08 / 0.25)
              </button>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(120px, 1fr))', gap: 8 }}>
              {(['±10% 單價', '±5% 單價', '±1% 單價'] as const).map((lbl, idx) => (
                <label key={lbl} style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
                  <span>{lbl} (NT$)</span>
                  <input
                    type="number"
                    min={0.01}
                    max={100}
                    step={0.1}
                    value={unitPrices[idx]}
                    onChange={(e) => {
                      const next = [...unitPrices] as [number, number, number];
                      next[idx] = Math.max(0.01, Math.min(100, Number(e.target.value) || 0.01));
                      setUnitPrices(next);
                    }}
                    className="mono"
                    style={{ padding: '4px 6px', borderRadius: 5, border: '1px solid var(--border-color)', background: 'var(--bg-surface)' }}
                  />
                </label>
              ))}
              <label style={{ fontSize: 12, display: 'flex', flexDirection: 'column', gap: 2 }}>
                <span>良率門檻線 ({yieldThresholdPct}%)</span>
                <input
                  type="range"
                  min={50}
                  max={99.5}
                  step={0.5}
                  value={yieldThresholdPct}
                  onChange={(e) => setYieldThresholdPct(Number(e.target.value))}
                />
              </label>
            </div>
          </div>
        </details>
      </div>

      {/* 243 組合互動柏拉圖 Canvas 卡片 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">
            243 組合柏拉圖前緣圖（{evaluated.frontierIndices.length} 組點估計非支配方案）
          </h3>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
            <button
              type="button"
              className={`btn btn-sm ${yMode === 'yield' ? 'btn-active' : ''}`}
              onClick={() => setYMode('yield')}
            >
              BOM vs. 良率
            </button>
            <button
              type="button"
              className={`btn btn-sm ${yMode === 'effCost' ? 'btn-active' : ''}`}
              onClick={() => setYMode('effCost')}
            >
              BOM vs. 整板成本
            </button>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <input
                type="checkbox"
                checked={showErrorBars}
                onChange={(e) => setShowErrorBars(e.target.checked)}
              />
              <span>前緣 Wilson 誤差棒</span>
            </label>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                exportCanvasPng(
                  canvasRef.current,
                  `pareto_243_F${fixedCost}.png`,
                  `243 Combos | F=NT$${fixedCost} | Champion=${bestTotal.label} | Sweep N=${sweepTrials}`,
                  theme === 'dark' ? '#111c30' : '#ffffff',
                  theme === 'dark' ? '#cbd5e1' : '#334155'
                )
              }
            >
              下載 PNG
            </button>
          </div>
        </div>

        <div className="canvas-wrap">
          <canvas
            ref={canvasRef}
            style={{ cursor: 'crosshair' }}
            aria-label="243 種電阻公差組合柏拉圖最佳化散佈圖"
            onMouseMove={(e) => setClusterPoints(findClusterAt(e.clientX, e.clientY))}
            onClick={(e) => {
              const found = findClusterAt(e.clientX, e.clientY);
              setClusterPoints(found);
              if (found.length > 0) {
                setAllGrades(found[0].grades, true);
              }
            }}
          />
        </div>

        {/* 懸停／點擊重疊點清單（同時支援觸控裝置） */}
        {clusterPoints.length > 0 && (
          <div className="callout callout-info" style={{ marginTop: 8 }}>
            <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
              游標位置偵測到 {clusterPoints.length} 組方案（點擊任一組立即載入至左側電路圖）：
            </div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {clusterPoints.map((pt) => (
                <button
                  key={pt.index}
                  type="button"
                  className="btn btn-sm mono"
                  onClick={() => setAllGrades(pt.grades, true)}
                >
                  {pt.label} · BOM ${pt.bom.toFixed(2)} · 良率 {pt.yieldPct.toFixed(2)}% [
                  {pt.wilson.lowPct.toFixed(2)}–{pt.wilson.highPct.toFixed(2)}%] · 整板 $
                  {pt.effTotal.toFixed(2)}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="chart-caption">
          綠方塊＝整板總成本冠軍（{bestTotal.label}）；紅三角＝達 ≥{yieldThresholdPct}% 門檻最省料（
          {bestThreshold ? bestThreshold.label : '無'}）；金光環＝目前選中。註：前緣依 N=
          {sweepTrials.toLocaleString()} 點估計判定，近距離方案可能因抽樣誤差翻轉。
        </div>
      </div>

      {/* 可篩選 16 組前緣／全部 243 組資料表 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">柏拉圖前緣排行榜（點擊任一列立即切換左側電路）</h3>
          <div style={{ display: 'flex', gap: 6 }}>
            <button
              type="button"
              className={`btn btn-sm ${tableScope === 'front' ? 'btn-active' : ''}`}
              onClick={() => setTableScope('front')}
            >
              僅看前緣 ({evaluated.frontierIndices.length} 組)
            </button>
            <button
              type="button"
              className={`btn btn-sm ${tableScope === 'all' ? 'btn-active' : ''}`}
              onClick={() => setTableScope('all')}
            >
              全部 243 組（依整板成本排序）
            </button>
          </div>
        </div>

        <div className="table-scroll" style={{ maxHeight: 300 }}>
          <table className="data-table">
            <thead>
              <tr>
                <th>組合 (R1/R2/R3/R4/R5)</th>
                <th>BOM (NT$)</th>
                <th>良率 (95% Wilson CI)</th>
                <th>失敗數 / N</th>
                <th>整板良品成本 (NT$)</th>
                <th>狀態</th>
              </tr>
            </thead>
            <tbody className="mono">
              {tableRows.map((row) => (
                <tr
                  key={row.index}
                  className={row.index === selectedIndex ? 'row-highlight' : ''}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setAllGrades(row.grades, true)}
                >
                  <td>
                    <strong>{row.label}</strong>
                  </td>
                  <td>${row.bom.toFixed(2)}</td>
                  <td>
                    {row.yieldPct.toFixed(2)}% [{row.wilson.lowPct.toFixed(2)},{' '}
                    {row.wilson.highPct.toFixed(2)}]
                  </td>
                  <td>
                    {row.wilson.failCount} / {row.trials.toLocaleString()}
                  </td>
                  <td>${row.effTotal.toFixed(2)}</td>
                  <td>
                    {row.index === evaluated.bestTotalIdx ? (
                      <span className="pill pill-green">總成本冠軍</span>
                    ) : row.index === evaluated.bestThresholdIdx ? (
                      <span className="pill pill-blue">≥{yieldThresholdPct}% 最省料</span>
                    ) : row.isPareto ? (
                      <span className="pill pill-muted">柏拉圖前緣</span>
                    ) : (
                      <span style={{ color: 'var(--text-muted)' }}>被支配</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
