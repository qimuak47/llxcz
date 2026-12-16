const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2400);
  await page.mouse.click(640, 418);
  await page.waitForTimeout(3600);
  const info = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const mk = (id, name, grade, desc, effect) => ({ id, name, grade, element: 'none', desc, effect });
    g.stats.equippedTreasures = [mk('e10','风雷拳套','earth','x',{}), null, null, null, null];
    g.stats.treasures = [mk('e10','风雷拳套','earth','x',{}), mk('e8','召雷符','earth','x',{})];
    const ui = window.PhaserGame.scene.getScene('UI');
    ui.showTreasurePanel();
    // 直接切成关
    ui.treasureFrame.close();
    ui.showTreasurePanel();
    return {};
  });
  await page.evaluate(() => { JSON.parse(localStorage.getItem('lao_lei_save_v1')); });
  // 用 UI 开关点击
  const box = await page.evaluate(() => { const ui = window.PhaserGame.scene.getScene('UI'); return { cx: innerWidth/2, cy: innerHeight/2, hh: ui.treasureFrame.halfH }; });
  await page.mouse.click(box.cx + 12, box.cy - box.hh + 78 + 9);
  await page.waitForTimeout(700);
  const dbg = await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    return {
      tweens: ui.treasureGlowTweens.length,
      alphas: ui.treasureGlowTweens.map(t => t.targets[0].alpha),
      active: ui.treasureGlowTweens.map(t => t.isPlaying?.() ?? null),
    };
  });
  console.log(JSON.stringify(dbg));
  await page.screenshot({ path: '/home/user/llxcz/.shot/dbg-glow.png' });
  await b.close();
})();
