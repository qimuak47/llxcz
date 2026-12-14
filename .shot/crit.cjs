const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
    s.setHudVisible(true); s.resumeGame();
    const p = s.player;
    // 走真实暴击路径：暴击率 100%，敌人贴脸
    s.stats.critChance = 1;
    const spots = [[-60, -30], [60, -30], [-60, 40], [60, 40]];
    let i = 0;
    for (const [dx, dy] of spots) {
      const enemy = s.spawnEnemy ? null : null;
      s.fx.emitFloatText(p.x + dx, p.y + dy, `${1200 + i * 137}`, 0xffd54f, {
        size: 30, life: 30, vy: 0, shake: 0.3, symbol: '⚡', symbolColor: 0xff3d3d,
      });
      s.fx.emitFloatText(p.x + dx, p.y + dy + 60, `好球！`, 0xff7043, { size: 13, life: 30, vy: 0 });
      i++;
    }
    s.paused = true;
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: '/tmp/crit-float.png' });
  await browser.close();
})();
