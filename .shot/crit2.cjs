const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
    s.setHudVisible(true); s.resumeGame();
    s.stats.critChance = 1;
    // 一堆假目标围在身边，让普攻雷弹真实命中并暴击
    if (s.spawnEnemy) {}
    // 直接走暴击飘字同一条渲染路径（符号 + 金色数字），跑起来看对齐
    s.fx.emitFloatText(s.player.x - 40, s.player.y - 70, '1200', 0xffd54f, { size: 30, life: 6, vy: -30, shake: 0.3, boltColor: 0xff3d3d });
    s.fx.emitFloatText(s.player.x + 45, s.player.y - 70, '1337', 0xffd54f, { size: 30, life: 6, vy: -30, shake: 0.3, boltColor: 0xff3d3d });
    s.fx.emitFloatText(s.player.x - 40, s.player.y - 20, '1474', 0xffd54f, { size: 30, life: 6, vy: -30, shake: 0.3, boltColor: 0xff3d3d });
    s.fx.emitFloatText(s.player.x + 45, s.player.y - 20, '1611', 0xffd54f, { size: 30, life: 6, vy: -30, shake: 0.3, boltColor: 0xff3d3d });
    s.emitFloatText(s.player.x, s.player.y + 30, '好球！', 0xff7043, { size: 13, life: 4, vy: -46 });
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: '/tmp/crit-live.png' });
  const st = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    return { enemies: s.enemies?.getChildren?.().length ?? -1, floats: s.fx.floatTexts.length,
      sample: s.fx.floatTexts.slice(-4).map(f => ({ c: f.txt.text, tx: Math.round(f.txt.x), sx: Math.round(f.sym?.x ?? -1), sw: f.sym?.displayWidth })) };
  });
  console.log(JSON.stringify(st));
  await browser.close();
})();
