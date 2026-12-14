import { useEffect } from 'react';
import { CircuitWorkbench } from './components/CircuitWorkbench';
import { CodeDrawer } from './components/CodeDrawer';
import { CornerAndCompare } from './components/CornerAndCompare';
import { DemoBar } from './components/DemoBar';
import { ExportAndParity } from './components/ExportAndParity';
import { MonteCarloLab } from './components/MonteCarloLab';
import { ParetoExplorer } from './components/ParetoExplorer';
import { TopBar } from './components/TopBar';
import { bomOfGrades, formatGradesLabel } from './engine/pareto';
import { computeCircuitHash, useSimStore } from './state/useSimStore';
import type { TabId } from './state/urlSync';

const TABS: { id: TabId; label: string }[] = [
  { id: 'mc', label: '1. 即時蒙地卡羅' },
  { id: 'pareto', label: '2. 243 柏拉圖與 F 光譜' },
  { id: 'corners', label: '3. 32 頂點證明＆PK' },
  { id: 'parity', label: '4. C 原始碼對照與重現' },
];

export default function App() {
  const tab = useSimStore((s) => s.tab);
  const setTab = useSimStore((s) => s.setTab);
  const runSimulation = useSimStore((s) => s.runSimulation);
  const pauseSimulation = useSimStore((s) => s.pauseSimulation);
  const resumeSimulation = useSimStore((s) => s.resumeSimulation);
  const resetToBaseline = useSimStore((s) => s.resetToBaseline);

  const grades = useSimStore((s) => s.grades);
  const customUniformTolPct = useSimStore((s) => s.customUniformTolPct);
  const circuit = useSimStore((s) => s.circuit);
  const distribution = useSimStore((s) => s.distribution);
  const truncate = useSimStore((s) => s.truncate);
  const fixedCost = useSimStore((s) => s.fixedCost);
  const unitPrices = useSimStore((s) => s.unitPrices);
  const simSummary = useSimStore((s) => s.simSummary);
  const simParamsHash = useSimStore((s) => s.simParamsHash);
  const simResultHash = useSimStore((s) => s.simResultHash);
  const sweepCircuitHash = useSimStore((s) => s.sweepCircuitHash);
  const isSummaryFresh = simSummary !== null && simResultHash === simParamsHash;

  const isParetoStale =
    sweepCircuitHash !== computeCircuitHash(circuit, distribution, truncate);

  // 首次掛載立刻執行一次瞬間模擬（< 60ms）填滿 KPI 與圖表
  useEffect(() => {
    runSimulation(false);
  }, [runSimulation]);

  // 全域鍵盤快捷鍵：1~4 切分頁、Space 播放/暫停、R 還原基準
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLButtonElement ||
        e.target instanceof HTMLAnchorElement
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      if (e.key === '1') setTab('mc');
      else if (e.key === '2') setTab('pareto');
      else if (e.key === '3') setTab('corners');
      else if (e.key === '4') setTab('parity');
      else if (e.key === 'r' || e.key === 'R') resetToBaseline();
      else if (e.key === ' ' && useSimStore.getState().tab === 'mc') {
        e.preventDefault();
        const st = useSimStore.getState();
        if (st.simStatus === 'running') pauseSimulation();
        else if (st.simStatus === 'paused') resumeSimulation();
        else runSimulation(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [setTab, resetToBaseline, pauseSimulation, resumeSimulation, runSimulation]);

  const bom = customUniformTolPct === null ? bomOfGrades(grades, unitPrices) : null;
  const effCost =
    bom !== null && isSummaryFresh && simSummary && simSummary.wilson.yieldPct > 0
      ? (fixedCost + bom) / (simSummary.wilson.yieldPct / 100)
      : null;

  return (
    <div className="app-shell">
      <TopBar />

      {/* 行動版 Sticky 迷你摘要條 */}
      <div className="mobile-mini-bar mono" aria-label="當前模擬摘要">
        <span>
          <strong>
            {customUniformTolPct !== null
              ? `±${customUniformTolPct}%`
              : formatGradesLabel(grades)}
          </strong>
        </span>
        <span>
          良率：{isSummaryFresh && simSummary ? `${simSummary.wilson.yieldPct.toFixed(2)}%` : '計算中…'}
        </span>
        <span>整板：{effCost !== null ? `NT$${effCost.toFixed(2)}` : '—'}</span>
      </div>

      <main className="main-grid">
        <CircuitWorkbench />

        <section className="right-pane" aria-label="分析與視覺化舞台">
          <div className="tab-bar" role="tablist" aria-label="分析模組分頁">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className="tab-btn"
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                <span>{t.label}</span>
                {t.id === 'pareto' && isParetoStale && (
                  <span className="stale-dot" title="電路條件已變更，柏拉圖快取待重掃" />
                )}
              </button>
            ))}
          </div>

          <div role="tabpanel">
            {tab === 'mc' && <MonteCarloLab />}
            {tab === 'pareto' && <ParetoExplorer />}
            {tab === 'corners' && <CornerAndCompare />}
            {tab === 'parity' && <ExportAndParity />}
          </div>
        </section>
      </main>

      <footer className="app-footer">
        <div>
          <strong>taylortung · NCHU EECS</strong> ｜ 國立中興大學計算機程式（C 語言）期末專題延伸互動驗證平台（零個資公開版）
        </div>
        <div className="mono">
          快捷鍵：[Space] 播放/暫停 · [1–4] 切分頁 · [R] 還原基準 · [←/→] 課堂 Demo
        </div>
      </footer>

      <DemoBar />
      <CodeDrawer />
    </div>
  );
}
