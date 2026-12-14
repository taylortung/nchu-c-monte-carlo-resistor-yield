import { useEffect, useMemo, useRef, useState } from 'react';
import baseline from '../data/baseline.json';
import { analyzeSensitivity, solveNominal } from '../engine/kvl';
import { formatGradesLabel, gradesToTol } from '../engine/pareto';
import type { DistributionMode, Vec5 } from '../engine/types';
import { BASELINE_CIRCUIT_HASH, computeCircuitHash, useSimStore } from '../state/useSimStore';
import { exportCanvasPng } from '../utils/exportFiles';

function getThemeColors(theme: 'light' | 'dark') {
  if (theme === 'dark') {
    return {
      bg: '#111c30',
      grid: '#1e293b',
      axis: '#64748b',
      text: '#cbd5e1',
      muted: '#94a3b8',
      bar: '#38bdf8',
      barFill: 'rgba(56, 189, 248, 0.28)',
      overlay: '#f59e0b',
      spec: '#f87171',
      specFill: 'rgba(16, 185, 129, 0.12)',
      pass: '#10b981',
      fail: '#f87171',
      ciFill: 'rgba(56, 189, 248, 0.22)',
      line: '#38bdf8',
    };
  }
  return {
    bg: '#ffffff',
    grid: '#e2e8f0',
    axis: '#64748b',
    text: '#1e293b',
    muted: '#64748b',
    bar: '#0284c7',
    barFill: 'rgba(2, 132, 199, 0.24)',
    overlay: '#ea580c',
    spec: '#dc2626',
    specFill: 'rgba(5, 150, 105, 0.1)',
    pass: '#059669',
    fail: '#dc2626',
    ciFill: 'rgba(2, 132, 199, 0.18)',
    line: '#0f294a',
  };
}

export function MonteCarloLab() {
  const theme = useSimStore((s) => s.theme);
  const grades = useSimStore((s) => s.grades);
  const customUniformTolPct = useSimStore((s) => s.customUniformTolPct);
  const circuit = useSimStore((s) => s.circuit);
  const distribution = useSimStore((s) => s.distribution);
  const truncate = useSimStore((s) => s.truncate);
  const trials = useSimStore((s) => s.trials);
  const seed = useSimStore((s) => s.seed);
  const simStatus = useSimStore((s) => s.simStatus);
  const simSpeed = useSimStore((s) => s.simSpeed);
  const simSummary = useSimStore((s) => s.simSummary);
  const simParamsHash = useSimStore((s) => s.simParamsHash);
  const simResultHash = useSimStore((s) => s.simResultHash);
  const isBaselineCircuit = computeCircuitHash(circuit, distribution, truncate) === BASELINE_CIRCUIT_HASH;
  const isFinalStatsReady = simStatus === 'done' && simSummary !== null && simResultHash === simParamsHash;
  const scatterResistorIdx = useSimStore((s) => s.scatterResistorIdx);
  const histOverlayPreset = useSimStore((s) => s.histOverlayPreset);

  const runSimulation = useSimStore((s) => s.runSimulation);
  const pauseSimulation = useSimStore((s) => s.pauseSimulation);
  const resumeSimulation = useSimStore((s) => s.resumeSimulation);
  const instantFinishSimulation = useSimStore((s) => s.instantFinishSimulation);
  const setSimSpeed = useSimStore((s) => s.setSimSpeed);
  const setTrials = useSimStore((s) => s.setTrials);
  const setDistribution = useSimStore((s) => s.setDistribution);
  const setTruncate = useSimStore((s) => s.setTruncate);
  const setScatterResistorIdx = useSimStore((s) => s.setScatterResistorIdx);
  const setHistOverlayPreset = useSimStore((s) => s.setHistOverlayPreset);
  const setCodeDrawerKey = useSimStore((s) => s.setCodeDrawerKey);
  const setTab = useSimStore((s) => s.setTab);

  const [convAutoZoom, setConvAutoZoom] = useState(false);
  const [liveAnnounce, setLiveAnnounce] = useState('');

  const histCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const convCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scatCanvasRef = useRef<HTMLCanvasElement | null>(null);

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

  // 模擬完成時透過 aria-live 播報一次（動畫中不洗版）
  useEffect(() => {
    if (simStatus === 'done' && simSummary) {
      setLiveAnnounce(
        `模擬完成：共 ${simSummary.trials} 次，良率 ${simSummary.wilson.yieldPct.toFixed(2)}%，失敗 ${simSummary.failCount} 次。`
      );
    }
  }, [simStatus, simSummary]);

  // 繪製 B1: i2 機率分佈直方圖（固定 X 軸與相對頻率 Y 軸）
  useEffect(() => {
    const canvas = histCanvasRef.current;
    if (!canvas || !simSummary) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(rect.width);
      const h = 230;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const c = getThemeColors(theme);
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { l: 48, r: 22, t: 18, b: 42 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;

      const xMin = simSummary.histMin;
      const xMax = simSummary.histMax;
      const xMap = (x: number) => pad.l + ((x - xMin) / (xMax - xMin)) * pw;

      let yMax = 10;
      for (const b of simSummary.bins) {
        if (b.relPct > yMax) yMax = b.relPct;
      }
      const overlayBins =
        isBaselineCircuit && histOverlayPreset !== 'none'
          ? baseline.histograms[histOverlayPreset]
          : null;
      if (overlayBins) {
        for (const b of overlayBins) {
          if (b.relPct > yMax) yMax = b.relPct;
        }
      }
      yMax = Math.ceil(yMax * 1.15);
      const yMap = (y: number) => pad.t + ph - (y / yMax) * ph;

      // 格線
      ctx.strokeStyle = c.grid;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const yy = pad.t + (ph * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.l, yy);
        ctx.lineTo(w - pad.r, yy);
        ctx.stroke();
        const label = ((yMax * (4 - i)) / 4).toFixed(1);
        ctx.fillStyle = c.muted;
        ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${label}%`, pad.l - 6, yy + 4);
      }

      // 合格規格帶底色
      if (nom.isValidSpec) {
        const sx1 = Math.max(pad.l, Math.min(w - pad.r, xMap(nom.specLowmA)));
        const sx2 = Math.max(pad.l, Math.min(w - pad.r, xMap(nom.specHighmA)));
        ctx.fillStyle = c.specFill;
        ctx.fillRect(sx1, pad.t, Math.max(1, sx2 - sx1), ph);
      }

      // 當前配置直方圖折線＋填色
      ctx.beginPath();
      simSummary.bins.forEach((b, idx) => {
        const xx = xMap(b.center);
        const yy = yMap(b.relPct);
        if (idx === 0) ctx.moveTo(xx, yy);
        else ctx.lineTo(xx, yy);
      });
      ctx.strokeStyle = c.bar;
      ctx.lineWidth = 2.2;
      ctx.stroke();

      ctx.lineTo(xMap(simSummary.bins[simSummary.bins.length - 1].center), pad.t + ph);
      ctx.lineTo(xMap(simSummary.bins[0].center), pad.t + ph);
      ctx.closePath();
      ctx.fillStyle = c.barFill;
      ctx.fill();

      // 疊加基準線（選配）
      if (overlayBins) {
        ctx.beginPath();
        overlayBins.forEach((b, idx) => {
          const xx = xMap(b.center);
          const yy = yMap(b.relPct);
          if (idx === 0) ctx.moveTo(xx, yy);
          else ctx.lineTo(xx, yy);
        });
        ctx.strokeStyle = c.overlay;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([5, 4]);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      // 規格上下界紅虛線
      if (nom.isValidSpec) {
        ctx.strokeStyle = c.spec;
        ctx.lineWidth = 1.8;
        ctx.setLineDash([4, 4]);
        for (const bx of [nom.specLowmA, nom.specHighmA]) {
          const xx = xMap(bx);
          if (xx >= pad.l && xx <= w - pad.r) {
            ctx.beginPath();
            ctx.moveTo(xx, pad.t);
            ctx.lineTo(xx, pad.t + ph);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
      }

      // X 軸標籤
      ctx.fillStyle = c.muted;
      ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (let i = 0; i <= 4; i++) {
        const xv = xMin + ((xMax - xMin) * i) / 4;
        ctx.fillText(xv.toFixed(2), xMap(xv), h - 22);
      }
      ctx.fillText('負載電流 i2 (mA)', pad.l + pw / 2, h - 6);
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
  }, [simSummary, theme, nom, histOverlayPreset]);

  // 繪製 B2: 對數收斂曲線（逐點 95% Wilson 信賴帶）
  useEffect(() => {
    const canvas = convCanvasRef.current;
    if (!canvas || !simSummary) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(rect.width);
      const h = 215;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const c = getThemeColors(theme);
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { l: 46, r: 14, t: 16, b: 30 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;

      const pts = simSummary.convergence;
      const logMin = Math.log10(10);
      const logMax = Math.log10(Math.max(100, trials));
      const xMap = (n: number) => pad.l + ((Math.log10(Math.max(10, n)) - logMin) / (logMax - logMin)) * pw;

      let yMin = 20;
      let yMax = 104;
      if (convAutoZoom && pts.length > 0) {
        const ys = pts.flatMap((p) => [p.lowPct, p.highPct]);
        yMin = Math.max(0, Math.floor(Math.min(...ys) - 2));
        yMax = Math.min(101, Math.ceil(Math.max(...ys) + 1));
        if (yMax - yMin < 2) yMin = Math.max(0, yMax - 2);
      }
      const yMap = (y: number) => pad.t + ph - ((y - yMin) / (yMax - yMin)) * ph;

      // 格線
      ctx.strokeStyle = c.grid;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const yy = pad.t + (ph * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.l, yy);
        ctx.lineTo(w - pad.r, yy);
        ctx.stroke();
        const val = yMax - ((yMax - yMin) * i) / 4;
        ctx.fillStyle = c.muted;
        ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(`${val.toFixed(0)}%`, pad.l - 5, yy + 4);
      }

      if (pts.length > 1) {
        // 逐點 95% Wilson 信賴帶
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const xx = xMap(p.n);
          const yy = yMap(p.highPct);
          if (idx === 0) ctx.moveTo(xx, yy);
          else ctx.lineTo(xx, yy);
        });
        for (let i = pts.length - 1; i >= 0; i--) {
          ctx.lineTo(xMap(pts[i].n), yMap(pts[i].lowPct));
        }
        ctx.closePath();
        ctx.fillStyle = c.ciFill;
        ctx.fill();

        // 主收斂折線
        ctx.beginPath();
        pts.forEach((p, idx) => {
          const xx = xMap(p.n);
          const yy = yMap(p.yieldPct);
          if (idx === 0) ctx.moveTo(xx, yy);
          else ctx.lineTo(xx, yy);
        });
        ctx.strokeStyle = c.line;
        ctx.lineWidth = 2.2;
        ctx.stroke();
      }

      // 對數 X 軸刻度
      ctx.fillStyle = c.muted;
      ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      for (const tick of [10, 100, 1000, 10000, 100000]) {
        if (tick <= trials * 1.1) {
          ctx.fillText(tick >= 1000 ? `${tick / 1000}k` : String(tick), xMap(tick), h - 9);
        }
      }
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
  }, [simSummary, theme, trials, convAutoZoom]);

  // 繪製 B3: ΔRk (%) vs i2 散佈圖（PASS 綠圓點 / FAIL 紅叉號）
  useEffect(() => {
    const canvas = scatCanvasRef.current;
    if (!canvas || !simSummary) return;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      if (rect.width <= 0) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(rect.width);
      const h = 215;
      canvas.width = Math.round(w * dpr);
      canvas.height = Math.round(h * dpr);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      const c = getThemeColors(theme);
      ctx.fillStyle = c.bg;
      ctx.fillRect(0, 0, w, h);

      const pad = { l: 48, r: 14, t: 16, b: 30 };
      const pw = w - pad.l - pad.r;
      const ph = h - pad.t - pad.b;

      const xBound = Math.max(tolPct[scatterResistorIdx] * 1.12, 1.2);
      const ySpan = Math.max(Math.abs(nom.i2mA) * 0.11, Math.abs(nom.specHighmA - nom.specLowmA) * 1.8);
      const yMin = nom.i2mA - ySpan;
      const yMax = nom.i2mA + ySpan;

      const xMap = (x: number) => pad.l + ((x + xBound) / (2 * xBound)) * pw;
      const yMap = (y: number) => pad.t + ph - ((y - yMin) / (yMax - yMin)) * ph;

      // 格線
      ctx.strokeStyle = c.grid;
      ctx.lineWidth = 1;
      for (let i = 0; i <= 4; i++) {
        const yy = pad.t + (ph * i) / 4;
        ctx.beginPath();
        ctx.moveTo(pad.l, yy);
        ctx.lineTo(w - pad.r, yy);
        ctx.stroke();
        const val = yMax - ((yMax - yMin) * i) / 4;
        ctx.fillStyle = c.muted;
        ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
        ctx.textAlign = 'right';
        ctx.fillText(val.toFixed(1), pad.l - 5, yy + 4);
      }

      // 繪製最多 3,000 點（PASS 綠圓 / FAIL 紅叉號）
      for (const pt of simSummary.scatter) {
        const xx = xMap(pt.deltasPct[scatterResistorIdx]);
        const yy = yMap(pt.i2mA);
        if (xx < pad.l || xx > w - pad.r || yy < pad.t || yy > pad.t + ph) continue;
        if (pt.isPass) {
          ctx.fillStyle = c.pass;
          ctx.beginPath();
          ctx.arc(xx, yy, 1.8, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.strokeStyle = c.fail;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          ctx.moveTo(xx - 2.3, yy - 2.3);
          ctx.lineTo(xx + 2.3, yy + 2.3);
          ctx.moveTo(xx + 2.3, yy - 2.3);
          ctx.lineTo(xx - 2.3, yy + 2.3);
          ctx.stroke();
        }
      }

      // 水平規格線
      if (nom.isValidSpec) {
        ctx.strokeStyle = c.text;
        ctx.lineWidth = 1.6;
        ctx.setLineDash([4, 4]);
        for (const by of [nom.specLowmA, nom.specHighmA]) {
          const yy = yMap(by);
          if (yy >= pad.t && yy <= pad.t + ph) {
            ctx.beginPath();
            ctx.moveTo(pad.l, yy);
            ctx.lineTo(w - pad.r, yy);
            ctx.stroke();
          }
        }
        ctx.setLineDash([]);
      }

      // X 軸標籤
      ctx.fillStyle = c.muted;
      ctx.font = '11px "Cascadia Mono", ui-monospace, monospace';
      ctx.textAlign = 'center';
      ctx.fillText(`-${xBound.toFixed(1)}%`, pad.l + 14, h - 9);
      ctx.fillText(`ΔR${scatterResistorIdx + 1} (%)`, pad.l + pw / 2, h - 9);
      ctx.fillText(`+${xBound.toFixed(1)}%`, w - pad.r - 14, h - 9);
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
  }, [simSummary, theme, nom, scatterResistorIdx, tolPct]);

  const configLabel =
    customUniformTolPct !== null ? `Mode3_±${customUniformTolPct}%` : formatGradesLabel(grades);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      {/* 首屏一句話結論橫幅＋主行動按鈕 */}
      <div className="headline-banner">
        <div>
          <strong style={{ color: 'var(--brand-navy)' }}>
            {isBaselineCircuit ? '核心發現：' : '報告基準參考（目前為自訂探索條件）：'}
          </strong>
          <span>
            黃金混搭 <code className="mono">1/1/1/5/5</code> 僅需 <code className="mono">NT$5.50</code>{' '}
            料錢即可達 <code className="mono">99.83%</code> 良率，整板良品總成本{' '}
            <code className="mono">NT$25.54</code> 全場最低。
          </span>
        </div>
        <button
          type="button"
          className="btn btn-sm"
          onClick={() => setTab('pareto')}
        >
          切至 243 柏拉圖拖拉 F →
        </button>
      </div>

      {/* 播放與模擬控制卡 */}
      <div className="card">
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            {simStatus === 'running' ? (
              <button type="button" className="btn btn-primary" onClick={pauseSimulation}>
                ⏸ 暫停
              </button>
            ) : simStatus === 'paused' ? (
              <button type="button" className="btn btn-primary" onClick={resumeSimulation}>
                ▶ 繼續播放
              </button>
            ) : (
              <button type="button" className="btn btn-primary" onClick={() => runSimulation(true)}>
                ▶ 播放蒙地卡羅收斂
              </button>
            )}

            {(simStatus === 'running' || simStatus === 'paused') && (
              <button type="button" className="btn" onClick={instantFinishSimulation}>
                ⚡ 瞬間完成
              </button>
            )}

            <div style={{ display: 'inline-flex', gap: 4 }}>
              {([1, 2, 5] as const).map((sp) => (
                <button
                  key={sp}
                  type="button"
                  className={`btn btn-sm ${simSpeed === sp ? 'btn-active' : ''}`}
                  onClick={() => setSimSpeed(sp)}
                >
                  {sp}x
                </button>
              ))}
            </div>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span>N =</span>
              <select
                value={trials}
                onChange={(e) => setTrials(Number(e.target.value))}
                style={{
                  padding: '4px 7px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-surface)',
                }}
              >
                <option value={10000}>10,000（極速）</option>
                <option value={50000}>50,000（Stage 1 精度）</option>
                <option value={200000}>200,000（Stage 2 基準）</option>
              </select>
            </label>

            <label style={{ fontSize: 12.5, display: 'inline-flex', alignItems: 'center', gap: 5 }}>
              <span>分佈：</span>
              <select
                value={distribution}
                onChange={(e) => setDistribution(e.target.value as DistributionMode)}
                style={{
                  padding: '4px 7px',
                  borderRadius: 6,
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-surface)',
                }}
              >
                <option value="uniform">均勻分佈（原版 C 保守基準）</option>
                <option value="gaussian_3sigma">常態分佈（假設製程 σ = tol/3）</option>
                <option value="gaussian_var_matched">變異數匹配常態（σ = tol/√3）</option>
              </select>
            </label>
          </div>
        </div>

        {/* 常態分佈公平比較與截斷定義說明 */}
        {distribution !== 'uniform' && (
          <div className="callout callout-info" style={{ marginTop: 10 }}>
            <div>
              <strong>分佈比較公平性提醒（本網站延伸功能，非原版 C 對齊項）：</strong>
              {distribution === 'gaussian_3sigma' ? (
                <span>
                  同標稱公差下，均勻分佈變異數為 <code className="mono">tol²/3</code>、假設{' '}
                  <code className="mono">σ = tol/3</code> 之常態變異數為{' '}
                  <code className="mono">tol²/9</code>（<strong>差 3 倍</strong>，標準差小 1.73 倍），良率上升主要來自變異數假設縮小。
                  {!truncate && ' 未截斷時單顆有 0.27% 超出公差，5 顆至少一顆超界機率約 1.34%。'}
                </span>
              ) : (
                <span>
                  此模式將常態變異數匹配至與均勻分佈相同（<code className="mono">tol²/3</code>），用於獨立觀察「鐘形形狀效應」而非變異數差異。
                </span>
              )}
            </div>
            <label
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                marginTop: 6,
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              <input
                type="checkbox"
                checked={truncate}
                onChange={(e) => setTruncate(e.target.checked)}
              />
              <span>
                截斷於 ±tol%（嚴格採拒絕抽樣 Rejection Sampling，絕不 clamp 堆積邊界；σ=tol/3 截斷後實際 SD ≈ 0.987σ）
              </span>
            </label>
          </div>
        )}

        {simSummary && simSummary.nonPositiveClampCount > 0 && (
          <div className="callout callout-warn" style={{ marginTop: 8 }}>
            ⚠ 極端常態尾端觸發非正電阻防護夾限{' '}
            <strong className="mono">{simSummary.nonPositiveClampCount}</strong> 次（已防護為 10⁻⁶ Ω）。
          </div>
        )}
      </div>

      {/* 圖 B1：負載電流 i2 分佈直方圖 */}
      <div className="card">
        <div className="card-header">
          <h3 className="card-title">圖 B1 · 負載電流 i2 機率分佈直方圖（120 bins，固定 X 軸）</h3>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
            <label style={{ fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
              <span>疊加基準：</span>
              <select
                value={histOverlayPreset}
                onChange={(e) =>
                  setHistOverlayPreset(e.target.value as 'none' | 'all1' | 'all5' | 'all10')
                }
                style={{
                  padding: '2px 6px',
                  borderRadius: 5,
                  border: '1px solid var(--border-color)',
                  background: 'var(--bg-surface)',
                  fontSize: 12,
                }}
              >
                <option value="none">不疊加</option>
                <option value="all1">全 ±1% (基準)</option>
                <option value="all5">全 ±5% (基準)</option>
                <option value="all10">全 ±10% (基準)</option>
              </select>
            </label>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() =>
                exportCanvasPng(
                  histCanvasRef.current,
                  `hist_${configLabel.replace(/\//g, '-')}.png`,
                  `Config: ${configLabel} | N=${trials} | Dist=${distribution} | Seed=${seed}`,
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
          <canvas ref={histCanvasRef} aria-label="負載電流 i2 機率分佈直方圖" />
        </div>
        <div className="chart-caption">
          綠色陰影與紅虛線為合格規格 [{nom.specLowmA.toFixed(3)}, {nom.specHighmA.toFixed(3)}] mA；目前已完成{' '}
          <span className="mono">{simSummary?.trials.toLocaleString() ?? 0}</span> 次抽樣。
        </div>
      </div>

      {/* 圖 B2 與 B3 並排 */}
      <div className="charts-two-col">
        <div className="card">
          <div className="card-header">
            <h3 className="card-title">圖 B2 · 對數收斂曲線（逐點 95% Wilson 帶）</h3>
            <button
              type="button"
              className={`btn btn-sm ${convAutoZoom ? 'btn-active' : ''}`}
              onClick={() => setConvAutoZoom(!convAutoZoom)}
            >
              {convAutoZoom ? '固定 20–104%' : '自動放大細節'}
            </button>
          </div>
          <div className="canvas-wrap">
            <canvas ref={convCanvasRef} aria-label="蒙地卡羅良率對數收斂曲線" />
          </div>
          <div className="chart-caption">
            陰影為各對數檢查點之<strong>逐點（pointwise）95% Wilson 信賴帶</strong>（非同時信賴帶）。
          </div>
        </div>

        <div className="card">
          <div className="card-header">
            <h3 className="card-title">圖 B3 · 電阻偏移 ΔR{scatterResistorIdx + 1} vs. i2 散佈</h3>
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
              {[2, 0, 1, 3, 4].map((rIdx) => (
                <button
                  key={rIdx}
                  type="button"
                  className={`btn btn-sm ${scatterResistorIdx === rIdx ? 'btn-active' : ''}`}
                  style={{ padding: '2px 7px', fontSize: 11.5 }}
                  onClick={() => setScatterResistorIdx(rIdx)}
                >
                  R{rIdx + 1} ({sens[rIdx].equalTolVarSharePct.toFixed(0)}%)
                </button>
              ))}
            </div>
          </div>
          <div className="canvas-wrap">
            <canvas ref={scatCanvasRef} aria-label="單顆電阻偏移量與負載電流散佈圖" />
          </div>
          <div className="chart-caption">
            前 3,000 筆樣本（綠圓 PASS／紅叉 FAIL）；切換 R3→R5 可直觀看見斜帶變為水平雲帶。
          </div>
        </div>
      </div>

      {/* 精簡統計列 ＋ 可展開完整分位數 */}
      <div className="card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          <div className="mono" style={{ display: 'flex', gap: 16, flexWrap: 'wrap', fontSize: 13 }}>
            <span>
              <strong>Mean:</strong> {isFinalStatsReady && simSummary ? `${simSummary.meanmA.toFixed(4)} mA` : '—'}
            </span>
            <span>
              <strong>Std:</strong> {isFinalStatsReady && simSummary ? `${simSummary.stdmA.toFixed(4)} mA` : '—'}
            </span>
            <span>
              <strong>Pass:</strong>{' '}
              {simSummary && simResultHash === simParamsHash
                ? `${simSummary.passCount.toLocaleString()} / ${simSummary.trials.toLocaleString()}`
                : '—'}
            </span>
            <span>
              <strong>Yield:</strong>{' '}
              {simSummary && simResultHash === simParamsHash
                ? `${simSummary.wilson.yieldPct.toFixed(3)}%`
                : '—'}
            </span>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setCodeDrawerKey('rng')}
          >
            &lt;/&gt; 查看 30-bit 抽樣 C 程式碼
          </button>
        </div>

        <details className="drawer" style={{ marginTop: 10 }}>
          <summary>展開完整分位數統計（Min / P5 / Median / P95 / Max / 運算耗時）</summary>
          {simSummary && (
            <div
              className="mono"
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fit, minmax(135px, 1fr))',
                gap: 8,
                marginTop: 8,
                fontSize: 12.5,
              }}
            >
              <div>Min: {simSummary.minmA.toFixed(4)} mA</div>
              <div>P5: {simSummary.p5mA.toFixed(4)} mA</div>
              <div>Median: {simSummary.medianmA.toFixed(4)} mA</div>
              <div>P95: {simSummary.p95mA.toFixed(4)} mA</div>
              <div>Max: {simSummary.maxmA.toFixed(4)} mA</div>
              <div>耗時: {simSummary.elapsedMs.toFixed(0)} ms</div>
            </div>
          )}
        </details>
      </div>

      <div className="sr-only" aria-live="polite" style={{ position: 'absolute', left: -9999 }}>
        {liveAnnounce}
      </div>
    </div>
  );
}
