/**
 * 小红书小工具产物冒烟：`npm run smoke:xhs`
 *
 * 只做一件本地浏览器能做的事：**在容器最坑的那个环境差异下把页面拉起来**。
 * 具体是把 `navigator` 冻结（`Object.preventExtensions`）并注入假的
 * `window.xhs.miniTool`，然后断言：
 *   1. 首屏 splash 被移除（说明 bundle 跑通、Phaser 启动成功）；
 *   2. canvas 建出来、`window.PhaserGame` 存在；
 *   3. 能进第一局（Game 场景 active）。
 *
 * 为什么值得单独留一条：容器里 Navigator 不可扩展，Phaser 的能力探测会对它赋值而抛错，
 * 整个 bundle 在初始化阶段就断了 —— 本地不冻结 navigator 是复现不出来的（v1.2.2 的坑）。
 *
 * 浏览器：优先 `CHROME_PATH`，其次 playwright 自带的 chromium；都没有就跳过（退出码 0），
 * 不把「没装浏览器」当成产物问题。
 */
import { existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ENTRY = join(ROOT, 'dist-xhs', 'index.html');

if (!existsSync(ENTRY)) {
  console.error(`✗ 未找到 ${ENTRY}，请先执行 npm run pack:xhs`);
  process.exit(1);
}

let chromium;
try {
  ({ chromium } = await import('playwright'));
} catch {
  console.log('= 未安装 playwright，跳过冒烟（产物本身不受影响）');
  process.exit(0);
}

const candidates = [process.env.CHROME_PATH, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/local/bin/chromium'].filter(Boolean);
const executablePath = candidates.find((p) => existsSync(p));

let browser;
try {
  browser = await chromium.launch({
    ...(executablePath ? { executablePath } : {}),
    args: ['--no-sandbox', '--allow-file-access-from-files'],
  });
} catch (e) {
  console.log(`= 无法启动浏览器，跳过冒烟：${String(e.message || e).split('\n')[0]}`);
  process.exit(0);
}

const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
const errors = [];
page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`console: ${m.text()}`);
});

// 模拟容器：Navigator 不可扩展 + 注入 xhs SDK（存储接口正常返回）
await page.addInitScript(() => {
  try {
    Object.preventExtensions(navigator);
  } catch {
    // 某些内核本来就不可扩展，忽略
  }
  window.xhs = {
    miniTool: {
      getLaunchOptions: () => Promise.resolve({ miniToolEnv: { buildVersion: 9550001 } }),
      getStorage: () => Promise.resolve({ data: '' }),
      setStorage: () => Promise.resolve({ errMsg: 'setStorage:ok' }),
      removeStorage: () => Promise.resolve({}),
      setKeepScreenOn: () => Promise.resolve({ errMsg: 'setKeepScreenOn:ok' }),
    },
  };
});

const problems = [];
await page.goto(pathToFileURL(ENTRY).href, { waitUntil: 'load' });
await page.waitForTimeout(4000);

const boot = await page.evaluate(() => ({
  splash: !!document.getElementById('boot-splash'),
  canvas: !!document.querySelector('#game-container canvas'),
  game: !!window.PhaserGame,
  renderer: window.PhaserGame ? window.PhaserGame.renderer.type : 0, // 1=Canvas 2=WebGL
}));
if (boot.splash) problems.push('首屏 splash 未移除（bundle 没跑通或引擎没启动）');
if (!boot.canvas) problems.push('没有创建 canvas');
if (!boot.game) problems.push('window.PhaserGame 不存在');

if (!boot.splash && boot.game) {
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(5000);
  const inGame = await page.evaluate(() => {
    const g = window.PhaserGame;
    const sc = g && g.scene.getScene('Game');
    return {
      active: !!(sc && sc.scene.isActive()),
      bgTiles: g ? Object.keys(g.textures.list).filter((k) => k.startsWith('art/bg/world')).length : 0,
    };
  });
  if (!inGame.active) problems.push('Game 场景没有进入（开局失败）');
  if (inGame.bgTiles !== 4) problems.push(`战场底图分块数异常：${inGame.bgTiles}（应为 4）`);
}

await browser.close();

const rendererName = boot.renderer === 2 ? 'WebGL' : boot.renderer === 1 ? 'Canvas' : '未知';
for (const e of errors) problems.push(e);

if (problems.length) {
  console.log(`✗ 冒烟失败（渲染器 ${rendererName}）`);
  for (const p of problems) console.log(`  ERROR ${p}`);
  process.exit(1);
}
console.log(`✓ 冒烟通过（渲染器 ${rendererName}）：splash 已移除、canvas 建立、可开局`);
