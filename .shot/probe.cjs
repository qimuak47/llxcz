const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2200);
  const r = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
    s.resumeGame(); s.paused = false;
    s.coin = 20; s.shopCost = 12;
    s.shopSystem.openShop({ x: s.player.x, y: s.player.y, used: false, destroy(){} });
    const g = s.add.graphics(); g.fillStyle(0x00ffff, 1); g.fillRect(-60, -10, 120, 20);
    const t = s.add.text(0, 0, '测试ABC', { fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '20px', color: '#ffffff' }).setOrigin(0.5);
    const c = s.add.container(s.player.x, s.player.y - 200, [g, t]).setDepth(160);
    const g2 = s.add.graphics(); g2.fillStyle(0xff00ff, 1); g2.fillRect(-60, 20, 120, 20);
    c.add(g2);
    return { ok: true, list: c.list.length };
  });
  console.log(JSON.stringify(r));
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/tmp/probe.png' });
  await browser.close();
})();
