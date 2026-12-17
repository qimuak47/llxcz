/**
 * 浏览器靶向验证的公用脚手架（开发期工具：不进产物，`src/` 不引用它）。
 *
 * ============ 两条道，别混着走 ============
 *
 * A. **纯数值 / 几何 / 文案** → 不开浏览器（约 1 秒）：
 *      npx esbuild .verify-x.ts --bundle --platform=node --format=cjs \
 *        --outfile=.verify-tmp.cjs && node .verify-tmp.cjs && rm .verify-tmp.cjs
 *    可直连的模块：`SpellConstants` / `EnvoyTuning` / `SpellRuntime` / `MarkSystem` /
 *    `UpgradeSystem` / `DefenseSystem` / `ui/UpgradeTier`（都刻意 Phaser-free）。
 *    「缝隙 21 = 14+6+1」「5 层 = 4.0×」这类断言全在这儿，不需要画面。
 *
 * B. **必须有引擎的东西** → 才用本文件：
 *    真实 `physics.overlap` / 场景事件链 / tween / 相机 / 渲染观感。
 *    一个批次**只开一次浏览器**：所有断言 + 需要的那张截图放同一个 session。
 *
 *    **启动成本实测（无头 Chromium）**：`openGame()` 一整套约 **23 s**，其中
 *    `chromium.launch` 0.2 s、`goto` 1.4 s、Menu 就绪 0.6 s、**`GameScene.create` ≈ 20 s**
 *    （它要烘 2880×1620 的世界底图与全部实体美术，软件光栅化下就是这么慢）。
 *    ⇒ 一个断言文件开一个进程 = 白烧 23 s；上一批次 8 个探针脚本 ≈ 3 分钟纯启动。
 *    能不开浏览器就别开（A 道），必须开就一次跑完。
 *
 * ============ 用法 ============
 *
 *   import { openGame, run, shotAround, close, printReport } from './scripts/probe-harness.mjs';
 *
 *   const h = await openGame();                      // 启动 + 进主线，约 3 s
 *   const r = await run(h, () => {
 *     const { ok, place, scene } = window.__P;
 *     const s = scene(), pl = s.player;
 *     place(pl, 1000, 1000);
 *     ok('碰撞圈同心', Math.abs(pl.body.center.x - pl.x) < 0.51, pl.body.center.x - pl.x);
 *   });
 *   await shotAround(h, '.shot.png', { wx: 1000, wy: 1000, w: 220, h: 150, dsf: 2 });
 *   await close(h);
 *   printReport(r);
 *
 * ============ 页面内辅助（注入到 `window.__P`） ============
 *   ok(name, cond, extra)     断言；结果在 close 前收集，不打印
 *   place(obj, x, y)          摆位置：`setPosition` + `body.updateFromGameObject`
 *                             ⚠ 不要用 `body.reset(x, y)` —— 它走 `getTopLeft`、不套 offset，
 *                               1×1 底图的圆形碰撞体会整体偏 (r − 0.5)，测试会假失败
 *   step(entity, frames, tx, ty)  同步手推 `update(1/60)`：绕开无头 Chromium
 *                             rAF 被节流到 ~1 Hz 的问题，相位/计时类断言必须这么测
 *   scene()                   GameScene
 *   clearAnnouncements()      清掉盖在画面中央的世界公告（天劫降临 / 妖兽来袭）——
 *                             截图前不调它，拍到的多半是横幅
 *
 * ============ 截图的纪律 ============
 * 只在**视觉本身是这批交付物**时拍（新美术 / 改配色 / 改形状），
 * 且**一次拍一张能同时看到多个候选的图**（并排摆 3 个厚度/cm 变体），
 * 而不是「拍一张 → 看着不对 → 改 → 再拍」。
 * 拍之前先写判据（例：「1× 视距下两根枪的内缘缝隙 ≥ 30 px 可辨」），
 * 判据不过才改代码重拍。数值/几何判定永远优先于肉眼看图。
 */
import { chromium } from 'playwright';

const DEFAULT_URL = 'http://localhost:5173/';

/** 注入到页面上下文（`addInitScript`，早于游戏脚本） */
function initProbe() {
  const P = {
    R: { pass: [], fail: [] },
    reset() { P.R = { pass: [], fail: [] }; },
    ok(name, cond, extra) {
      (cond ? P.R.pass : P.R.fail).push(name + (extra === undefined ? '' : ` (${extra})`));
    },
    scene() { return window.PhaserGame.scene.keys.Game; },
    place(obj, x, y) {
      obj.setPosition(x, y);
      if (obj.body) obj.body.updateFromGameObject();
    },
    step(entity, frames, tx, ty) {
      for (let i = 0; i < frames; i++) entity.update(1 / 60, tx, ty);
    },
    clearAnnouncements(s) {
      const sc = s ?? P.scene();
      for (const o of [...sc.children.list]) {
        if (o.type !== 'Text') continue;
        if ((o.depth ?? 0) < 100) continue;
        sc.tweens.killTweensOf(o);
        o.destroy();
      }
    },
  };
  window.__P = P;
}

/**
 * 启动浏览器 + 进主线。
 * @param {{ width?: number, height?: number, dsf?: number, url?: string, touch?: boolean }} [opts]
 *   `dsf` > 1 时截图按 dsf 倍出像素（特写用）；世界 → CSS 坐标仍是 1:1
 *   （相机 zoom 与 `RENDER_SCALE` 同源，互相抵消）。
 *   `touch: true` 才会打开触摸模拟 —— 否则 CDP 的 `Input.dispatchTouchEvent`
 *   会被渲染进程直接丢掉（页面里一条 pointer 事件都收不到，很容易误判成"代码没生效"）。
 *   `timeout` 默认 30 s；`dsf >= 3` 时 `GameScene.create` 的软件光栅化会成倍变慢，
 *   实测 3× 下 30 s 不够（表现为「Game 场景一直不 active」，很容易误判成启动崩溃）。
 */
export async function openGame(opts = {}) {
  const browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: opts.width ?? 960, height: opts.height ?? 540 },
    deviceScaleFactor: opts.dsf ?? 1,
    hasTouch: opts.touch ?? false,
  });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message)));
  await page.addInitScript(initProbe);
  await page.goto(opts.url ?? DEFAULT_URL, { waitUntil: 'load' });
  // 主菜单场景 key：旧版叫 `Menu`，v1.2.x 起只剩电影风 `MenuCinematic`
  await page.waitForFunction(
    () => {
      const k = window.PhaserGame?.scene?.keys;
      return !!(k?.Menu || k?.MenuCinematic);
    },
    { polling: 100, timeout: 30000 },
  );
  // 不能在 evaluate 里直接 `scene.start('Game')`：从页面外部同步启动场景会
  // 落在 Phaser 的 step 之外，`create()` 里的烘焙与场景插件重入后 evaluate 永不返回
  // （实测挂死 >110 s，看起来像"启动崩溃"）。排队到下一个宏任务、再等 player 就绪。
  await page.evaluate(() => { setTimeout(() => window.PhaserGame.scene.start('Game'), 0); });
  await page.waitForFunction(
    () => {
      const g = window.PhaserGame.scene.keys.Game;
      return !!g?.player && g.scene.isActive();
    },
    { polling: 100, timeout: opts.timeout ?? 30000 },
  );
  // 停掉随机刷怪：断言与截图都不该被怪潮打乱（需要怪时在断言里自己 spawn）
  await page.evaluate(() => { window.__P.scene().spawnTimer = 1e9; });
  return { browser, page, errors };
}

/**
 * 跑一段页面内断言。`fn` 里用 `window.__P`，不要 import 任何东西
 * （它会被序列化后送进页面）。
 * @returns {{ pass: string[], fail: string[], pageErrors?: string[] }}
 */
export async function run(h, fn) {
  await h.page.evaluate(() => window.__P.reset());
  const extra = await h.page.evaluate(fn);
  const r = await h.page.evaluate(() => ({ pass: window.__P.R.pass, fail: window.__P.R.fail }));
  if (extra && typeof extra === 'object') Object.assign(r, extra);
  if (h.errors.length) r.pageErrors = [...h.errors];
  return r;
}

/**
 * 截「世界坐标附近」的一块。`w / h` 是设计像素（= CSS 像素）。
 * `dsf` 在 `openGame` 时给（同一 session 内固定）。
 */
export async function shotAround(h, path, area) {
  const cam = await h.page.evaluate(() => {
    const c = window.__P.scene().cameras.main;
    return { sx: c.scrollX, sy: c.scrollY, vw: window.innerWidth, vh: window.innerHeight };
  });
  const w = area.w ?? 240;
  const hh = area.h ?? 160;
  const x = Math.min(Math.max(0, area.wx - cam.sx - w / 2), Math.max(0, cam.vw - w));
  const y = Math.min(Math.max(0, area.wy - cam.sy - hh / 2), Math.max(0, cam.vh - hh));
  await h.page.screenshot({ path, clip: { x, y, width: w, height: hh } });
  return path;
}

export async function shotFull(h, path) {
  await h.page.screenshot({ path });
  return path;
}

export async function close(h) {
  await h.browser.close();
}

/** 打印结果；有失败时 `process.exitCode = 1`，便于 && 串联 */
export function printReport(r) {
  for (const s of r.pass ?? []) console.log('  PASS  ' + s);
  for (const s of r.fail ?? []) console.log('  FAIL  ' + s);
  for (const s of r.pageErrors ?? []) console.log('  PAGEERR ' + s);
  const p = (r.pass ?? []).length;
  const f = (r.fail ?? []).length + (r.pageErrors ?? []).length;
  console.log(`\n${p} passed, ${f} failed`);
  if (f > 0) process.exitCode = 1;
  return f === 0;
}
