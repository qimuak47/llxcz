/**
 * 小红书小工具打包：`npm run pack:xhs`
 *
 * 与网页版 `scripts/pack-single-file.mjs` 是两条产物线，互不影响：
 *   · 网页版：单文件 HTML（脚本内联），直接双击就能玩；
 *   · 小工具：zip 静态包，**脚本必须外置成经典脚本**（容器 CSP 禁内联、禁 module）。
 *
 * 流程：vite build（IIFE / ES2017）→ 改写入口 HTML → 静态门禁 → 压 zip。
 * 只做确定性的文本处理与体积检查，不猜业务语义。
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, existsSync, rmSync, mkdirSync, statSync, readdirSync } from 'node:fs';
import { join, resolve, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'dist-xhs');
const DIST = join(ROOT, 'dist');
const VERSION_FILE = join(ROOT, 'src', 'version.ts');

function readVersion() {
  const src = readFileSync(VERSION_FILE, 'utf8');
  const m = src.match(/^[ \t]*export[ \t]+const[ \t]+GAME_VERSION[ \t]*=[ \t]*['"]([^'"]+)['"]/m);
  if (!m) throw new Error(`未能从 ${VERSION_FILE} 解析出 GAME_VERSION`);
  return m[1];
}

const version = readVersion();

// 1. 构建
console.log('▸ vite build (xhs)');
execFileSync(process.execPath, [join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js'), 'build', '--config', 'vite.config.xhs.ts'], {
  cwd: ROOT,
  stdio: 'inherit',
});

// 2. 入口 HTML：index.xhs.html → index.html，并收尾成容器能吃的形态
const entry = join(OUT_DIR, 'index.xhs.html');
if (!existsSync(entry)) throw new Error(`未找到构建入口 ${entry}`);
let html = readFileSync(entry, 'utf8');
rmSync(entry);

// 去掉 modulepreload（IIFE 单脚本用不到），preload 指向外部也没有意义
html = html.replace(/<link[^>]+rel="modulepreload"[^>]*>\s*/g, '');
// 经典脚本：去掉 type="module" 与 crossorigin，加 defer
html = html.replace(
  /<script([^>]*?)type="module"([^>]*)><\/script>/g,
  (_m, before, after) => {
    const src = `${before}${after}`.match(/src="([^"]+)"/);
    if (!src) return '';
    return `<script defer src="${src[1]}"></script>`;
  },
);
html = html.replace(/<script([^>]*?)src="([^"]+)"([^>]*?)><\/script>/g, (m, a, src, b) => {
  if (m.includes('defer') || m.includes('async')) return m;
  return `<script defer src="${src}"></script>`;
});
// 内联事件处理器一律去掉（我们的入口本来没有，防止后续误加）
if (/\son[a-z]+="/i.test(html)) {
  throw new Error('index.html 里出现行内事件处理器（容器 CSP 禁止），请改用 addEventListener');
}
writeFileSync(join(OUT_DIR, 'index.html'), html, 'utf8');

// 3. JS 收尾：去掉 webpack 的 new Function 全局探测（classic script 下 this 就是 window）
const appJs = join(OUT_DIR, 'app.js');
if (!existsSync(appJs)) throw new Error('未找到 app.js');
let js = readFileSync(appJs, 'utf8');
const before = js.length;
js = js.split('new Function("return this")()').join('window');
// Phaser 的 Device 探测会读 localStorage.getItem（只判存在性）。容器内该存储不可用，
// 直接把探测结果写成 false，产物里不再出现 localStorage 调用。
js = js.replace('try{s.localStorage=!!localStorage.getItem}catch(o){s.localStorage=!1}', 's.localStorage=!1;');
// Phaser 内置 Loader 的 XHR 分支是死代码（本项目零 this.load 调用），
// 换成构造即抛错的占位类：万一以后误用，是本地报错而不是发出网络请求。
if (js.includes('new XMLHttpRequest')) {
  js = js.split('new XMLHttpRequest').join('new __OfflineRequest');
  js = 'function __OfflineRequest(){throw new Error("小工具内禁止网络请求")}\n' + js;
}

// 4) 容器把 Navigator 冻结了（不可扩展）：Phaser 的 Device 特性探测会写
//    `navigator.getUserMedia = ...` / `navigator.vibrate = ...`，赋值直接抛
//    TypeError: can't define property "getUserMedia": Navigator is not extensible，
//    整个 bundle 在模块初始化阶段就中断 —— 表现就是首屏一直停在「正在准备战场…」。
//    改成只读探测（本项目不用摄像头 / 麦克风 / 振动），产物里不再对这些属性赋值。
const camPatch = js.replace(
  'navigator.getUserMedia=navigator.getUserMedia||navigator.webkitGetUserMedia||navigator.mozGetUserMedia||navigator.msGetUserMedia||navigator.oGetUserMedia,window.URL=window.URL||window.webkitURL||window.mozURL||window.msURL,s.getUserMedia=s.getUserMedia&&!!navigator.getUserMedia&&!!window.URL,',
  's.getUserMedia=s.getUserMedia&&!!(navigator.getUserMedia||navigator.webkitGetUserMedia)&&!!(window.URL||window.webkitURL),',
);
if (camPatch === js) throw new Error('未能定位 Phaser 的 navigator.getUserMedia 赋值（上游变了？）');
js = camPatch;

const vibPatch = js.replace(
  'navigator.vibrate=navigator.vibrate||navigator.webkitVibrate||navigator.mozVibrate||navigator.msVibrate,navigator.vibrate&&(s.vibration=!0),',
  's.vibration=!!(navigator.vibrate||navigator.webkitVibrate),',
);
if (vibPatch === js) throw new Error('未能定位 Phaser 的 navigator.vibrate 赋值（上游变了？）');
js = vibPatch;

if (/navigator\.[A-Za-z]+\s*=/.test(js)) {
  const hit = js.match(/navigator\.[A-Za-z]+\s*=/)[0];
  throw new Error(`产物里仍有对 Navigator 的赋值：${hit}（冻结的 Navigator 上会抛错）`);
}
writeFileSync(appJs, js, 'utf8');
if (js.length !== before) console.log(`▸ 已消除 new Function 全局探测（${before - js.length} 字节）`);

// 4. 静态门禁
const problems = [];
const warns = [];

// 4.1 HTML 结构
if (!/^<!DOCTYPE html>/i.test(html.trim())) problems.push('index.html 缺少 <!DOCTYPE html>');
if (!/lang="zh-CN"/.test(html)) problems.push('index.html 缺少 lang="zh-CN"');
if (!/charset="?UTF-8"?/i.test(html)) problems.push('index.html 缺少 charset=UTF-8');
if (!/viewport-fit=cover/.test(html)) problems.push('viewport 缺少 viewport-fit=cover');
if (/<base\s/i.test(html)) problems.push('index.html 出现 <base>');
if (/<iframe|<object/i.test(html)) problems.push('index.html 出现 iframe / object');
if (/<meta[^>]+http-equiv=["']?Content-Security-Policy/i.test(html)) problems.push('index.html 自建了 CSP meta');

// 4.2 脚本形态
const scripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
for (const [, attrs, body] of scripts) {
  if (body.trim()) problems.push('index.html 存在内联 <script>（容器 CSP 禁止）');
  if (/type="module"/.test(attrs)) problems.push('index.html 存在 type="module" 脚本');
  if (!/src="\.\//.test(attrs)) problems.push(`脚本未用相对路径引用：${attrs.trim()}`);
}
if (!scripts.length) problems.push('index.html 没有任何 <script src>');

// 4.3 外部引用 / 禁用调用
const textFiles = [];
function walk(dir) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else textFiles.push(p);
  }
}
walk(OUT_DIR);

const allowedExt = new Set(['.html', '.css', '.js', '.json', '.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg', '.woff', '.woff2', '.mp3', '.m4a', '.aac', '.wav', '.mp4']);
for (const f of textFiles) {
  if (!allowedExt.has(extname(f).toLowerCase())) problems.push(`包内出现不支持的文件类型：${f.slice(OUT_DIR.length + 1)}`);
}

const banned = [
  [/\beval\s*\(/, 'eval('],
  [/new Function\s*\(/, 'new Function('],
  [/\bfetch\s*\(/, 'fetch('],
  [/new WebSocket\s*\(/, 'new WebSocket('],
  [/new EventSource\s*\(/, 'new EventSource('],
  [/new Worker\s*\(/, 'new Worker('],
  [/navigator\.serviceWorker/, 'navigator.serviceWorker'],
  [/requestFullscreen/, 'requestFullscreen'],
  [/navigator\.clipboard/, 'navigator.clipboard'],
  [/navigator\.geolocation/, 'navigator.geolocation'],
  [/DeviceOrientationEvent|DeviceMotionEvent/, '设备方向 / 运动事件'],
  [/XMLHttpRequest/, 'XMLHttpRequest'],
  [/WebAssembly\./, 'WebAssembly.'],
  [/\bwindow\.open\s*\(/, 'window.open('],
  [/(?:src|href)\s*=\s*["']https?:/i, 'src/href 指向外部域名'],
  [/url\(\s*["']?https?:/i, 'CSS url() 指向外部域名'],
  [/(?:^|[^\w$.])import\s*\(?\s*["']https?:/i, 'import 外部模块'],
];
for (const f of textFiles) {
  const ext = extname(f).toLowerCase();
  if (!['.html', '.js', '.css', '.json'].includes(ext)) continue;
  const raw = readFileSync(f, 'utf8');
  const content = ext === '.js' ? raw.replace(/\/\*[\s\S]*?\*\//g, '') : raw;
  const rel = f.slice(OUT_DIR.length + 1);
  for (const [re, label] of banned) {
    const hit = content.match(re);
    if (!hit) continue;
    if (label === 'XMLHttpRequest') {
      warns.push(`${rel}: Phaser 内置 Loader 的 XHR 分支（本项目零 this.load 调用，属死代码）`);
      continue;
    }
    problems.push(`${rel}: 命中禁用能力 ${label}`);
  }
}

// 4.4 体积
const zipName = `老雷幸存者-${version}-小红书.zip`;
const zipPath = join(DIST, zipName);
if (!existsSync(DIST)) mkdirSync(DIST, { recursive: true });
if (existsSync(zipPath)) rmSync(zipPath);
execFileSync('zip', ['-r', '-X', '-q', zipPath, '.', '-x', '*.DS_Store'], { cwd: OUT_DIR });

const MIB = 1024 * 1024;
const zipSize = statSync(zipPath).size;
const textTotal = textFiles.reduce((n, f) => {
  return ['.html', '.js', '.css', '.json'].includes(extname(f).toLowerCase()) ? n + statSync(f).size : n;
}, 0);
const biggest = textFiles
  .map((f) => ({ f: f.slice(OUT_DIR.length + 1), s: statSync(f).size }))
  .sort((a, b) => b.s - a.s)[0];

if (zipSize > 10 * MIB) problems.push(`zip ${(zipSize / MIB).toFixed(2)} MiB 超过 10 MiB 上限`);
else if (zipSize > 2 * MIB) warns.push(`zip ${(zipSize / MIB).toFixed(2)} MiB 超过 2 MiB 建议值`);
if (zipSize === 0) problems.push('zip 为空');

// 5. 报告
console.log('');
console.log(`▸ 产物：${zipPath}`);
console.log(`▸ 包体：${(zipSize / MIB).toFixed(2)} MiB（zip）／文本解压合计 ${(textTotal / MIB).toFixed(2)} MiB`);
console.log(`▸ 最大文本：${biggest.f} ${(biggest.s / MIB).toFixed(2)} MiB`);
console.log(`▸ 文件数：${textFiles.length}`);
for (const w of warns) console.log(`  WARN  ${w}`);
for (const p of problems) console.log(`  ERROR ${p}`);
if (problems.length) {
  console.log(`\n✗ 门禁未通过：${problems.length} 个错误，${warns.length} 个提示`);
  process.exit(1);
}
console.log(`\n✓ 门禁通过（${warns.length} 个提示，均需人工确认）`);
