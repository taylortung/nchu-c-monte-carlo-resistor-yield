/**
 * check-pii-and-paths.mjs
 * 以通用正則掃描專案原始碼、文件、CI 與 dist/ 建置產物（含本腳本自身）：
 *   1. 零個人敏感資訊（通用 Email、台灣手機號、學號格式；允許 GitHub noreply）
 *   2. 零本機絕對路徑（Windows / macOS / Linux / file://）
 *   3. dist/ 內無任何 .map sourcemap 檔案
 * 注意：錯誤輸出僅印出規則名稱與檔案路徑，絕不印出命中原文。
 */

import { readdirSync, readFileSync, statSync, existsSync } from 'node:fs';
import { dirname, extname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const WEB_DIR = resolve(__dirname, '..');
const ROOT_DIR = resolve(WEB_DIR, '..');

const REQUIRE_DIST = process.argv.includes('--require-dist');

// 嚴格採用通用特徵規則，不於原始碼中硬寫任何真實個資字面值
const GENERIC_PATTERNS = [
  {
    name: 'PersonalOrSchoolEmail',
    regex: /\b[A-Za-z0-9._%+-]+@(?:gmail\.com|mail\.nchu\.edu\.tw|yahoo\.com(?:\.tw)?|outlook\.com|hotmail\.com)\b/gi,
  },
  {
    name: 'TaiwanMobilePhone',
    regex: /\b09\d{2}[- ]?\d{3}[- ]?\d{3}\b/g,
  },
  {
    name: 'NchuStudentIdPattern',
    regex: /\b41\d{8}\b/g,
  },
  {
    name: 'WinLocalPath',
    regex: /[A-Za-z]:\\Users\\|[A-Za-z]:\/Users\//gi,
  },
  {
    name: 'UnixLocalHomePath',
    regex: /\/(?:Users|home)\/[A-Za-z0-9._-]+\//g,
  },
  {
    name: 'FileUriScheme',
    regex: /file:\/\/\//gi,
  },
];

const TEXT_EXTS = new Set(['.ts', '.tsx', '.js', '.mjs', '.css', '.html', '.json', '.md', '.txt', '.yml', '.yaml']);
const findings = [];

function scanFile(fullPath) {
  const rel = relative(ROOT_DIR, fullPath).replace(/\\/g, '/');
  if (extname(fullPath) === '.map') {
    findings.push(`[SOURCEMAP] Forbidden sourcemap file in ${rel}`);
    return;
  }
  if (!TEXT_EXTS.has(extname(fullPath))) {
    return;
  }
  const content = readFileSync(fullPath, 'utf8');
  for (const { name, regex } of GENERIC_PATTERNS) {
    regex.lastIndex = 0;
    if (regex.test(content)) {
      findings.push(`[${name}] Policy match detected in ${rel}`);
    }
  }
}

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (entry === 'node_modules' || entry === '.git' || entry === '.vite') continue;
      walk(full);
    } else {
      scanFile(full);
    }
  }
}

const distDir = resolve(WEB_DIR, 'dist');
if (REQUIRE_DIST && !existsSync(distDir)) {
  console.error('FAIL: --require-dist specified but web/dist/ does not exist.');
  process.exit(1);
}

// 掃描 web/（含本腳本自身與 dist/）、.github/ 與根目錄 README.md
walk(WEB_DIR);
const ghDir = resolve(ROOT_DIR, '.github');
if (existsSync(ghDir)) walk(ghDir);
const rootReadme = resolve(ROOT_DIR, 'README.md');
if (existsSync(rootReadme)) scanFile(rootReadme);

if (findings.length > 0) {
  console.error(`FAIL: Found ${findings.length} privacy/path issue(s):`);
  for (const f of findings) console.error('  -', f);
  process.exit(1);
}

console.log('PASS: Generic PII, local-path, and sourcemap scan passed across web/, .github/, and README.md.');
