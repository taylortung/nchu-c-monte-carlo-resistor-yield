/**
 * generate-baseline.mjs
 * 從上層目錄 14 份原版 C 程式輸出之 .dat 產生 web/src/data/baseline.json（單一資料來源）。
 * 支援 --check 模式供 CI 強制檢查 .dat 與 baseline.json 一致性。
 */

import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const WEB_DIR = resolve(__dirname, '..');
const ROOT_DIR = resolve(WEB_DIR, '..');
const OUT_FILE = resolve(WEB_DIR, 'src/data/baseline.json');

const C_SOURCE_COMMIT = 'e53631eb7d4d8fbdd11fe96bcfcac3cc266af21c';
const FIXED_SEED = 202612;
const SWEEP_TRIALS = 50000;
const DEEP_TRIALS = 200000;

const DAT_FILES = [
  'pareto_all.dat',
  'pareto_front.dat',
  'pareto_best_total.dat',
  'pareto_best95.dat',
  'pareto_thresholds.dat',
  'hist_tol1.dat',
  'hist_hybrid.dat',
  'hist_tol5.dat',
  'hist_tol10.dat',
  'spec_bounds.dat',
  'yield_conv.dat',
  'scatter_pass.dat',
  'scatter_fail.dat',
  'scatter_spec.dat',
];

function sha256File(filepath) {
  // 統一將 CRLF 正規化為 LF，確保 Windows 本機與 Linux CI 之 SHA-256 一致
  const normalized = readFileSync(filepath, 'utf8').replace(/\r\n/g, '\n');
  return createHash('sha256').update(normalized, 'utf8').digest('hex');
}

function readDataLines(filename) {
  const full = resolve(ROOT_DIR, filename);
  if (!existsSync(full)) {
    throw new Error(`Missing required source file: ${filename}`);
  }
  return readFileSync(full, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));
}

function parseGradeLabel(label) {
  const parts = label.split('/');
  if (parts.length !== 5) {
    throw new Error(`Invalid config label: ${label}`);
  }
  return parts.map((p) => {
    if (p === '10') return 0;
    if (p === '5') return 1;
    if (p === '1') return 2;
    throw new Error(`Unexpected tolerance token '${p}' in ${label}`);
  });
}

function gradesToIndex(grades) {
  let idx = 0;
  let mul = 1;
  for (let k = 0; k < 5; k++) {
    idx += grades[k] * mul;
    mul *= 3;
  }
  return idx;
}

/** 精準模擬 Windows MinGW MSVCRT LCG，計算黃金向量與 Stage 2 起始狀態 */
function computeRngCheckpoints() {
  let state = FIXED_SEED >>> 0;
  const next15 = () => {
    state = (Math.imul(state, 214013) + 2531011) >>> 0;
    return (state >>> 16) & 0x7fff;
  };

  const first10Rand15 = [];
  for (let i = 0; i < 10; i++) {
    first10Rand15.push(next15());
  }

  // 重頭快轉 Stage 1: 243 * 50,000 trials * 5 resistors * 2 calls to rand() = 121,500,000 calls
  state = FIXED_SEED >>> 0;
  const stage1Calls = 243 * SWEEP_TRIALS * 5 * 2;
  for (let i = 0; i < stage1Calls; i++) {
    state = (Math.imul(state, 214013) + 2531011) >>> 0;
  }

  // Stage 2 四組（All 1%, 1/1/1/5/5, All 5%, All 10%），每組 200,000 * 5 * 2 = 2,000,000 calls
  const stage2CallsPerGroup = DEEP_TRIALS * 5 * 2;
  const stage2StartRngStates = [];
  for (let g = 0; g < 4; g++) {
    stage2StartRngStates.push(state >>> 0);
    for (let i = 0; i < stage2CallsPerGroup; i++) {
      state = (Math.imul(state, 214013) + 2531011) >>> 0;
    }
  }

  return { first10Rand15, stage2StartRngStates };
}

function parseHistogram(filename) {
  const lines = readDataLines(filename);
  if (lines.length !== 120) {
    throw new Error(`${filename}: expected 120 bins, got ${lines.length}`);
  }
  return lines.map((line) => {
    const [centerStr, relPctStr, countStr] = line.split(/\s+/);
    return {
      center: Number(centerStr),
      relPct: Number(relPctStr),
      count: Number.parseInt(countStr, 10),
    };
  });
}

function buildBaseline() {
  const sourceDatHashes = {};
  for (const name of DAT_FILES) {
    sourceDatHashes[name] = sha256File(resolve(ROOT_DIR, name));
  }

  // 1. 解析 pareto_all.dat（驗證 243 組唯一且順序對應三進位）
  const paretoAllLines = readDataLines('pareto_all.dat');
  if (paretoAllLines.length !== 243) {
    throw new Error(`pareto_all.dat: expected 243 rows, got ${paretoAllLines.length}`);
  }
  const seenIndices = new Set();
  const paretoAll = paretoAllLines.map((line, rowIdx) => {
    const [bomStr, yieldStr, effStr, label] = line.split(/\s+/);
    const bom = Number(bomStr);
    const yieldPct = Number(yieldStr);
    const effTotal = Number(effStr);
    const grades = parseGradeLabel(label);
    const combIdx = gradesToIndex(grades);
    if (combIdx !== rowIdx) {
      throw new Error(`pareto_all.dat row ${rowIdx}: ternary index mismatch (${combIdx} vs ${rowIdx})`);
    }
    if (seenIndices.has(combIdx)) {
      throw new Error(`pareto_all.dat: duplicate combination index ${combIdx}`);
    }
    seenIndices.add(combIdx);
    if (!(yieldPct >= 0 && yieldPct <= 100)) {
      throw new Error(`pareto_all.dat row ${rowIdx}: yield out of [0,100]: ${yieldPct}`);
    }
    const passCount = Math.round((yieldPct / 100) * SWEEP_TRIALS);
    return {
      index: combIdx,
      grades,
      label,
      bom,
      yieldPct,
      passCount,
      effTotal,
    };
  });

  // 2. 解析 pareto_front.dat（驗證 16 組）
  const paretoFrontLines = readDataLines('pareto_front.dat');
  if (paretoFrontLines.length !== 16) {
    throw new Error(`pareto_front.dat: expected 16 rows, got ${paretoFrontLines.length}`);
  }
  const paretoFrontIndices = paretoFrontLines.map((line) => {
    const parts = line.split(/\s+/);
    return gradesToIndex(parseGradeLabel(parts[3]));
  });

  // 3. 解析 yield_conv.dat
  const convLines = readDataLines('yield_conv.dat');
  if (convLines.length !== 53) {
    throw new Error(`yield_conv.dat: expected 53 checkpoints, got ${convLines.length}`);
  }
  const convergence = convLines.map((line) => {
    const [nStr, y1, yHyb, y5, y10] = line.split(/\s+/);
    return {
      n: Number.parseInt(nStr, 10),
      all1: Number(y1),
      hybrid: Number(yHyb),
      all5: Number(y5),
      all10: Number(y10),
    };
  });

  // 4. 解析 Stage 2 四組直方圖
  const histograms = {
    all1: parseHistogram('hist_tol1.dat'),
    hybrid: parseHistogram('hist_hybrid.dat'),
    all5: parseHistogram('hist_tol5.dat'),
    all10: parseHistogram('hist_tol10.dat'),
  };

  // 5. 計算 RNG 黃金向量與 Stage 2 起始狀態
  const { first10Rand15, stage2StartRngStates } = computeRngCheckpoints();

  return {
    schemaVersion: 1,
    cSourceCommit: C_SOURCE_COMMIT,
    seed: FIXED_SEED,
    sweepTrials: SWEEP_TRIALS,
    deepTrials: DEEP_TRIALS,
    ternaryEncoding: 'R1=digit0(LSB) .. R5=digit4(MSB); 0=10%, 1=5%, 2=1%',
    nominalCircuit: {
      rNom: [100, 220, 330, 150, 100],
      v1: 12.0,
      v2: 5.0,
      specTolPct: 3.0,
      fixedCost: 20.0,
      gradeTol: [10.0, 5.0, 1.0],
      gradePrice: [0.3, 0.5, 1.5],
    },
    first10Rand15,
    stage2StartRngStates,
    sourceDatHashes,
    paretoFrontIndices,
    paretoAll,
    convergence,
    histograms,
  };
}

const isCheck = process.argv.includes('--check');
const baseline = buildBaseline();
const serialized = JSON.stringify(baseline, null, 2) + '\n';

if (isCheck) {
  if (!existsSync(OUT_FILE)) {
    console.error('FAIL: src/data/baseline.json does not exist. Run `npm run baseline`.');
    process.exit(1);
  }
  const existing = readFileSync(OUT_FILE, 'utf8');
  if (existing !== serialized) {
    console.error('FAIL: src/data/baseline.json is out of sync with root .dat files. Run `npm run baseline`.');
    process.exit(1);
  }
  console.log('PASS: src/data/baseline.json matches all 14 root .dat files.');
} else {
  mkdirSync(dirname(OUT_FILE), { recursive: true });
  writeFileSync(OUT_FILE, serialized, 'utf8');
  console.log(
    `Generated ${OUT_FILE} (${(Buffer.byteLength(serialized, 'utf8') / 1024).toFixed(1)} KB, 243 combos, 16 Pareto front).`
  );
}
