import { useEffect } from 'react';
import { useSimStore } from '../state/useSimStore';

const DEMO_SCRIPTS = [
  {
    step: '1 / 4',
    title: '反面教材：全 ±5% 看似省料，其實最貴',
    text: '5 顆全買 ±5% 料錢只要 NT$2.50，但良率暴跌至 64.35%，報廢損耗把整板良品總成本拉高到 NT$34.96！',
  },
  {
    step: '2 / 4',
    title: '總成本冠軍：1/1/1/5/5（只把前三大敏感電阻升到 ±1%）',
    text: 'R3 (44.2%)、R1 (30.3%)、R2 (16.8%) 佔 91.3% 變異。只升級這三顆，料錢 NT$5.50（比全 ±1% 省 26.7%），良率飆升至 99.83%，整板成本 NT$25.54 全場最低！',
  },
  {
    step: '3 / 4',
    title: '理論零缺陷冠軍：1/1/1/1/5 完全支配全 ±1%',
    text: '由線性網路分式線性單調性定理，極值必落於 32 頂點；1/1/1/1/5 的 32 頂點 [11.125, 11.764] mA 全在規格內，省下 R5 料錢還保證 100% 良率！',
  },
  {
    step: '4 / 4',
    title: '243 組合柏拉圖與固定成本 F 解析下包絡',
    text: '拖動上方固定成本 F 滑桿（NT$0～NT$500）：即使工廠固定成本變動 25 倍（NT$20～NT$500），1/1/1/5/5 始終穩坐唯一冠軍！',
  },
];

export function DemoBar() {
  const demoActive = useSimStore((s) => s.demoActive);
  const demoStep = useSimStore((s) => s.demoStep);
  const setDemoStep = useSimStore((s) => s.setDemoStep);
  const toggleDemoMode = useSimStore((s) => s.toggleDemoMode);

  useEffect(() => {
    if (!demoActive) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        setDemoStep(Math.min(3, demoStep + 1));
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setDemoStep(Math.max(0, demoStep - 1));
      } else if (e.key === 'Escape') {
        toggleDemoMode();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [demoActive, demoStep, setDemoStep, toggleDemoMode]);

  if (!demoActive) return null;

  const item = DEMO_SCRIPTS[demoStep] ?? DEMO_SCRIPTS[0];

  return (
    <aside className="demo-bar" aria-label="課堂簡報引導模式">
      <div style={{ flex: '1 1 360px' }}>
        <div style={{ fontSize: 12, color: '#38bdf8', fontWeight: 700 }}>
          課堂 Demo 引導 · 步驟 {item.step} — {item.title}
        </div>
        <div style={{ fontSize: 13, marginTop: 2 }}>{item.text}</div>
      </div>

      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
        <button
          type="button"
          className="btn btn-sm"
          style={{ background: '#1e293b', color: '#f8fafc', borderColor: '#475569' }}
          disabled={demoStep <= 0}
          onClick={() => setDemoStep(demoStep - 1)}
        >
          ← 上一步
        </button>
        <button
          type="button"
          className="btn btn-sm btn-primary"
          disabled={demoStep >= 3}
          onClick={() => setDemoStep(demoStep + 1)}
        >
          下一步 →
        </button>
        <button
          type="button"
          className="btn btn-sm"
          style={{ background: 'transparent', color: '#cbd5e1', borderColor: '#475569' }}
          onClick={toggleDemoMode}
        >
          關閉
        </button>
      </div>
    </aside>
  );
}
