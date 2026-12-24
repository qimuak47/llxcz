/**
 * 构建微信小游戏产物（阶段一：最小可运行验证）
 *
 * 为什么拆成多个文件：
 *   微信开发者工具对单个 JS 文件超过 2000KB 会提示「编译进程不处理」，导致真机/预览仍跑旧代码。
 *   业务 bundle（Phaser + 游戏逻辑）minify 后约 2.2MB，必须拆开，让每个 JS 文件都低于 2000KB。
 *
 * 流程：
 *   1. vite build（target es2017，CommonJS 输出，拆成 app.js + phaser.js 等 chunk）
 *      —— 把 ?. / ?? 等 ES2020 语法降级，旧 iOS JSC 才不报语法错误；
 *   2. 把 dist-minigame 下的 *.js 复制到 minigame/（app.js、phaser.js 等，均 gitignore）；
 *   3. minigame/game.js = [适配层 adapter] + `require('./app.js')` 启动器。
 *
 * 用法：
 *   npm run pack:minigame
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, copyFileSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MINIGAME_DIR = join(ROOT, 'minigame');
const BUILD_DIR = join(ROOT, 'dist-minigame');
const ADAPTER_FILE = join(ROOT, 'scripts', 'minigame', 'adapter.js');
const OUT_FILE = join(MINIGAME_DIR, 'game.js');
const VERSION_FILE = join(ROOT, 'src', 'version.ts');

/** 微信开发者工具单个 JS 文件的硬上限（超过会被编译进程跳过） */
const MAX_JS_BYTES = 2000 * 1000;

function readVersion() {
  const src = readFileSync(VERSION_FILE, 'utf8');
  const m = src.match(/^[ \t]*export[ \t]+const[ \t]+GAME_VERSION[ \t]*=[ \t]*['"]([^'"]+)['"]/m);
  return m ? m[1] : 'unknown';
}

function timestamp(d = new Date()) {
  const p = (n, w = 2) => String(n).padStart(w, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function kb(n) { return `${(n / 1024).toFixed(0)} KB`; }

console.log('[minigame] vite build (target es2017, cjs split) …');
const { build } = await import('vite');
await build({
  configFile: false,
  root: ROOT,
  logLevel: 'warn',
  build: {
    target: 'es2017',
    outDir: BUILD_DIR,
    emptyOutDir: true,
    minify: 'esbuild',
    cssCodeSplit: false,
    assetsInlineLimit: 100000000,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      input: join(ROOT, 'src', 'main.ts'),
      output: {
        format: 'cjs',
        entryFileNames: 'app.js',
        chunkFileNames: '[name].js',
        manualChunks(id) {
          const p = id.replace(/\\/g, '/');
          if (p.includes('/node_modules/phaser/')) return 'phaser';
          if (p.includes('/node_modules/')) return 'vendor';
          return undefined;
        },
      },
    },
  },
});

if (!existsSync(BUILD_DIR)) {
  throw new Error(`未找到构建目录 ${BUILD_DIR}`);
}

const chunkFiles = readdirSync(BUILD_DIR).filter((f) => f.endsWith('.js')).sort();
if (!chunkFiles.includes('app.js')) {
  throw new Error(`构建产物缺少 app.js（实际：${chunkFiles.join(', ') || '无'}）`);
}

let remainingOptionalChaining = 0;
let remainingNullish = 0;
let totalBytes = 0;
const chunkSummary = [];
for (const file of chunkFiles) {
  const src = join(BUILD_DIR, file);
  const text = readFileSync(src, 'utf8');
  const size = statSync(src).size;
  totalBytes += size;

  // 冒烟自检：小游戏入口使用 CommonJS，不能带静态 import / export / import.meta
  if (/^\s*(import|export)\s/m.test(text) || /\bimport\.meta\b/.test(text)) {
    throw new Error(`${file} 内出现 import/export/import.meta，不能直接作为小游戏 CommonJS 模块使用`);
  }
  remainingOptionalChaining += (text.match(/\?\.[A-Za-z_$[(]/g) || []).length;
  remainingNullish += (text.match(/\?\?/g) || []).length;

  if (size > MAX_JS_BYTES) {
    throw new Error(
      `${file} = ${size} 字节，超过微信开发者工具单文件 2000KB 上限（${MAX_JS_BYTES}），` +
      '需继续拆分或减小该 chunk 后再构建',
    );
  }
  chunkSummary.push(`${file} ${kb(size)}`);
}

if (remainingOptionalChaining || remainingNullish) {
  console.warn(`[minigame] 警告：es2017 产物仍含 ?. ×${remainingOptionalChaining}、?? ×${remainingNullish}（旧 iOS JSC 可能不认）`);
}

mkdirSync(MINIGAME_DIR, { recursive: true });
for (const file of chunkFiles) {
  copyFileSync(join(BUILD_DIR, file), join(MINIGAME_DIR, file));
}

const adapter = readFileSync(ADAPTER_FILE, 'utf8');
const version = readVersion();
const banner = `/* 老雷幸存者 · 微信小游戏入口 game.js
 * 自动生成，请勿手改 —— 重新生成请运行：npm run pack:minigame
 * 版本：${version}    生成时间：${timestamp()}
 * 结构：[薄适配层 adapter] → require('./app.js') → phaser.js 等拆分 chunk
 */\n`;

const out =
  banner +
  '/* ==================== adapter（scripts/minigame/adapter.js） ==================== */\n' +
  adapter.trimEnd() + '\n\n' +
  '/* ==================== 业务入口（CommonJS，见同目录 app.js / phaser.js） ==================== */\n' +
  "require('./app.js');\n";

writeFileSync(OUT_FILE, out, 'utf8');

console.log('[minigame] 已生成', OUT_FILE);
console.log(`[minigame] game.js = ${statSync(OUT_FILE).size} bytes（adapter ${kb(adapter.length)} + loader），版本 ${version}`);
console.log(`[minigame] 拆分产物（业务 ${kb(totalBytes)}）：${chunkSummary.join('，')}`);
