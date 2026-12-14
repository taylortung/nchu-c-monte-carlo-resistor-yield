import { useState } from 'react';
import {
  BASELINE_CIRCUIT_HASH,
  computeCircuitHash,
  useSimStore,
} from '../state/useSimStore';
import { encodeStateToSearch } from '../state/urlSync';
import { DEFAULT_CIRCUIT } from '../engine/kvl';
import { DEFAULT_GRADE_PRICE } from '../engine/pareto';
import { FIXED_SEED } from '../engine/rng';

export function TopBar() {
  const [copied, setCopied] = useState(false);

  const theme = useSimStore((s) => s.theme);
  const toggleTheme = useSimStore((s) => s.toggleTheme);
  const demoActive = useSimStore((s) => s.demoActive);
  const toggleDemoMode = useSimStore((s) => s.toggleDemoMode);

  const circuit = useSimStore((s) => s.circuit);
  const distribution = useSimStore((s) => s.distribution);
  const truncate = useSimStore((s) => s.truncate);
  const seed = useSimStore((s) => s.seed);
  const fixedCost = useSimStore((s) => s.fixedCost);
  const unitPrices = useSimStore((s) => s.unitPrices);
  const customUniformTolPct = useSimStore((s) => s.customUniformTolPct);

  const circuitHash = computeCircuitHash(circuit, distribution, truncate);
  const isBaseline =
    circuitHash === BASELINE_CIRCUIT_HASH &&
    seed === FIXED_SEED &&
    customUniformTolPct === null &&
    Math.abs(fixedCost - 20) < 1e-6 &&
    unitPrices.every((p, idx) => Math.abs(p - DEFAULT_GRADE_PRICE[idx]) < 1e-6) &&
    circuit.rNom.every((r, idx) => Math.abs(r - DEFAULT_CIRCUIT.rNom[idx]) < 1e-6);

  const handleCopyShare = async () => {
    const st = useSimStore.getState();
    const search = encodeStateToSearch(
      {
        tab: st.tab,
        grades: st.grades,
        circuit: st.circuit,
        distribution: st.distribution,
        truncate: st.truncate,
        trials: st.trials,
        seed: st.seed,
        fixedCost: st.fixedCost,
        unitPrices: st.unitPrices,
        yieldThresholdPct: st.yieldThresholdPct,
        customUniformTolPct: st.customUniformTolPct,
      },
      true
    );
    const fullUrl = `${window.location.origin}${window.location.pathname}${search}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt('複製以下分享連結：', fullUrl);
    }
  };

  return (
    <header className="topbar">
      <div className="topbar-brand">
        <div className="topbar-badge-logo" aria-hidden="true">
          MC
        </div>
        <div>
          <h1 className="topbar-title">三網目電路蒙地卡羅良率與成本最佳化</h1>
          <div className="topbar-sub">
            原版 C 語言專題線上互動驗證層（243 組合窮舉 · 1,295 萬次模擬對齊）
          </div>
        </div>
      </div>

      <div className="topbar-actions">
        {isBaseline ? (
          <span className="pill pill-green" title="與原版 Windows MinGW C 程式 Seed 202612 基準一致">
            ✓ 報告基準條件
          </span>
        ) : (
          <span className="pill pill-amber" title="已修改預設參數或分佈條件">
            ● 自訂探索條件
          </span>
        )}

        <button
          type="button"
          className={`btn btn-sm ${demoActive ? 'btn-primary' : ''}`}
          onClick={toggleDemoMode}
        >
          {demoActive ? '退出課堂 Demo' : '▶ 課堂 Demo 模式'}
        </button>

        <button type="button" className="btn btn-sm" onClick={handleCopyShare}>
          {copied ? '已複製連結 ✓' : '分享此配置'}
        </button>

        <button
          type="button"
          className="btn btn-sm"
          onClick={toggleTheme}
          aria-label="切換淺色與深色主題"
        >
          {theme === 'light' ? '深色模式' : '淺色模式'}
        </button>
      </div>
    </header>
  );
}
