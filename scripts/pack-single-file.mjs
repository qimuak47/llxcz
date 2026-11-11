/**
 * 打包单文件 HTML。
 *
 * 读取 src/version.ts 中的 GAME_VERSION，把 vite 构建产物 dist/index.html
 * 复制为带时间戳的独立文件：
 *
 *   老雷幸存者-<版本号>-<时间戳>.html
 *   例：老雷幸存者-v0.5-20261008-191305.html
 *
 * 用法：
 *   npm run pack              # 先 build 再打包
 *   node scripts/pack-single-file.mjs   # 只打包（dist/index.html 已存在时）
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const DIST = join(ROOT, 'dist');
const SOURCE = join(DIST, 'index.html');
const VERSION_FILE = join(ROOT, 'src', 'version.ts');

/**
 * 读取版本号（单一来源：src/version.ts）
 *
 * 只认行首的 `export const GAME_VERSION` 声明，避免把文档注释里出现的
 * 示例写法（例如注释中的引号包裹形式）误当成真正的版本号。
 */
function readVersion() {
  const src = readFileSync(VERSION_FILE, 'utf8');
  const m = src.match(/^[ \t]*export[ \t]+const[ \t]+GAME_VERSION[ \t]*=[ \t]*['"]([^'"]+)['"]/m);
  if (!m) {
    throw new Error(`未能从 ${VERSION_FILE} 解析出 GAME_VERSION，请检查其写法`);
  }
  return m[1];
}

/** 本地时间戳 YYYYMMDD-HHmmss（不用 toISOString，后者是 UTC 会差时区） */
function timestamp(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}`
    + `-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function humanSize(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

const version = readVersion();

// 兜底校验：解析结果若不像版本号（例如误匹配到注释占位符），直接失败而不是产出怪文件名
if (!/^v?\d+(\.\d+)*$/.test(version)) {
  console.error(`✗ 解析出的版本号不合法: ${JSON.stringify(version)}`);
  console.error('  请检查 src/version.ts 中 GAME_VERSION 的写法');
  process.exit(1);
}

if (!existsSync(SOURCE)) {
  console.error(`✗ 未找到构建产物 ${SOURCE}`);
  console.error('  请先执行 npm run build（或直接使用 npm run pack）');
  process.exit(1);
}

const outName = `老雷幸存者-${version}-${timestamp()}.html`;
const outPath = join(DIST, outName);

// 直接复制而非让 vite 输出到该名字：index.html 作为构建的稳定入口保持不变，
// 带时间戳的副本只作分发用，两者内容完全一致。
writeFileSync(outPath, readFileSync(SOURCE));

const size = statSync(outPath).size;
console.log(`✓ 已生成 ${outName}  (${humanSize(size)})`);

// 列出 dist 下所有单文件产物，便于确认最新一份
const bundles = readdirSync(DIST)
  .filter((f) => f.endsWith('.html') && f.startsWith('老雷幸存者-'))
  .sort();

if (bundles.length > 1) {
  console.log(`\ndist/ 下的历史产物（共 ${bundles.length} 份，最新在末行）：`);
  for (const b of bundles) {
    const mark = b === outName ? ' ← 本次' : '';
    console.log(`  ${b}${mark}`);
  }
  console.log('\n提示：旧产物不会自动删除，需要清理时请手动删除 dist/ 下不需要的文件。');
}
