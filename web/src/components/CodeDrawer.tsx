import { useEffect } from 'react';
import { C_CODE_PAIRS, GITHUB_C_BLOB } from '../data/cCodeSnippets';
import { useSimStore } from '../state/useSimStore';

export function CodeDrawer() {
  const key = useSimStore((s) => s.codeDrawerKey);
  const setKey = useSimStore((s) => s.setCodeDrawerKey);

  useEffect(() => {
    if (!key) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setKey(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [key, setKey]);

  if (!key) return null;
  const pair = C_CODE_PAIRS[key] ?? C_CODE_PAIRS.rng;

  return (
    <div
      className="code-drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="C 原始碼對照模式"
      onClick={(e) => {
        if (e.target === e.currentTarget) setKey(null);
      }}
    >
      <div className="code-drawer-panel">
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h2 className="card-title">{pair.title}</h2>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{pair.subtitle}</div>
          </div>
          <button type="button" className="btn btn-sm" onClick={() => setKey(null)}>
            關閉 ✕
          </button>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {Object.values(C_CODE_PAIRS).map((item) => (
            <button
              key={item.key}
              type="button"
              className={`btn btn-sm ${item.key === pair.key ? 'btn-active' : ''}`}
              onClick={() => setKey(item.key)}
            >
              {item.title.slice(0, 12)}…
            </button>
          ))}
        </div>

        <div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 6,
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            <span>
              原版 C 語言：<code>mc_circuit_yield.c</code>（第 {pair.cLineStart}–{pair.cLineEnd} 行）
            </span>
            <a
              href={`${GITHUB_C_BLOB}#L${pair.cLineStart}-L${pair.cLineEnd}`}
              target="_blank"
              rel="noreferrer"
              style={{ color: 'var(--brand-blue)' }}
            >
              在 GitHub 開啟原檔 ↗
            </a>
          </div>
          <pre className="code-block">{pair.cLines}</pre>
        </div>

        <div>
          <div style={{ marginBottom: 6, fontSize: 12.5, fontWeight: 700 }}>
            瀏覽器 1:1 對應引擎：<code>{pair.tsFile}</code>
          </div>
          <pre className="code-block">{pair.tsLines}</pre>
        </div>

        <div className="callout callout-info">
          <strong>平台對齊說明：</strong>本網站於瀏覽器中以 <code>Math.imul</code> 精準重現 Windows
          MinGW MSVCRT 的 32-bit LCG，故於 <code>Seed = 202612</code> 均勻分佈基準下與原版 C
          程式（Dev-C++）全部 1,295 萬次試驗之 <code>pass_count</code> 逐位相等。
        </div>
      </div>
    </div>
  );
}
