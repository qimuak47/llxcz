/**
 * 构建微信小游戏产物（阶段一：最小可运行验证）
 *
 * 流程：
 *   1. vite build（target es2017，产物仍由 singlefile 插件内联为 dist-minigame/index.html）
 *      —— 把 ?. / ?? 等 ES2020 语法降级，旧 iOS JSC 才不报语法错误；
 *   2. 抽出内联脚本正文（实测已是无 import / export 的纯脚本）；
 *   3. 与 scripts/minigame/adapter.js 拼成 minigame/game.js：
 *        [适配层 adapter] → [业务与 Phaser bundle（IIFE + 'use strict'）]
 *
 * 用法：
 *   npm run pack:minigame            # 完整构建（先 vite build 再拼装）
 *   node scripts/build-minigame.mjs --skip-build   # 复用已有 dist-minigame/index.html 只重新拼装
 */
import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const MINIGAME_DIR = join(ROOT, 'minigame');
const MINIGAME_HTML = join(ROOT, 'dist-minigame', 'index.html');
const ADAPTER_FILE = join(ROOT, 'scripts', 'minigame', 'adapter.js');
const OUT_FILE = join(MINIGAME_DIR, 'game.js');
const VERSION_FILE = join(ROOT, 'src', 'version.ts');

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

const skipBuild = process.argv.includes('--skip-build');

if (!skipBuild) {
  console.log('[minigame] vite build (target es2017) …');
  const { build } = await import('vite');
  await build({
    configFile: join(ROOT, 'vite.config.ts'),
    build: {
      target: 'es2017',
      outDir: 'dist-minigame',
      emptyOutDir: true,
    },
  });
}

if (!existsSync(MINIGAME_HTML)) {
  throw new Error(`未找到 ${MINIGAME_HTML}，请先不带 --skip-build 运行一次`);
}

const html = readFileSync(MINIGAME_HTML, 'utf8');
const scriptMatches = [...html.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)];
if (scriptMatches.length !== 1) {
  throw new Error(`预期 dist-minigame/index.html 内联 1 段脚本，实际 ${scriptMatches.length} 段`);
}
const bundle = scriptMatches[0][1];

// 冒烟自检：小游戏入口不能带静态 import / export / import.meta
if (/^\s*(import|export)\s/m.test(bundle) || /\bimport\.meta\b/.test(bundle)) {
  throw new Error('bundle 内出现 import/export/import.meta，不能直接作为 game.js 使用');
}

const remainingOptionalChaining = (bundle.match(/\?\.[A-Za-z_$[(]/g) || []).length;
const remainingNullish = (bundle.match(/\?\?/g) || []).length;
if (remainingOptionalChaining || remainingNullish) {
  console.warn(`[minigame] 警告：es2017 产物仍含 ?. ×${remainingOptionalChaining}、?? ×${remainingNullish}（旧 iOS JSC 可能不认）`);
}

const adapter = readFileSync(ADAPTER_FILE, 'utf8');
const version = readVersion();
const banner = `/* 老雷幸存者 · 微信小游戏入口 game.js
 * 自动生成，请勿手改 —— 重新生成请运行：npm run pack:minigame
 * 版本：${version}    生成时间：${timestamp()}
 * 结构：[薄适配层 adapter] → [业务与 Phaser bundle]
 */\n`;

const out =
  banner +
  '/* ==================== adapter（scripts/minigame/adapter.js） ==================== */\n' +
  adapter.trimEnd() + '\n\n' +
  '/* ==================== 业务与 Phaser bundle ==================== */\n' +
  "(function () {\n'use strict';\n" +
  bundle +
  '\n})();\n';

mkdirSync(MINIGAME_DIR, { recursive: true });
writeFileSync(OUT_FILE, out, 'utf8');

console.log('[minigame] 已生成', OUT_FILE);
console.log(`[minigame] game.js = ${statSync(OUT_FILE).size} bytes（adapter ${kb(adapter.length)} + bundle ${kb(bundle.length)}），版本 ${version}`);