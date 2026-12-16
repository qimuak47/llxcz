const { chromium } = require('playwright');
(async () => {
  for (const dpr of [1, 2]) {
    const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
    const page = await b.newPage({ viewport: { width: 900, height: 640 }, deviceScaleFactor: dpr });
    page.on('pageerror', e => console.log('PAGEERROR', e.message));
    await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
    await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
    await page.evaluate(() => window.PhaserGame.scene.start('Game'));
    await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 15000 });
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const s = window.PhaserGame.scene.getScene('Game');
      if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
      s.paused = false;
      s.coin = 999;
      // 拉出一个相机残差：先传送玩家，再立刻开坊市（相机还在 lerp 追）
      s.player.setPosition(s.player.x + 500, s.player.y);
      s.shopSystem.spawnShop();
      const shop = s.shops.getChildren()[0];
      s.shopSystem.openShop(shop);
    });
    await page.waitForTimeout(120);
    await page.screenshot({ path: `/home/user/llxcz/.shot/shop-dpr${dpr}-a.png` });
    const s1 = await page.evaluate(() => { const s = window.PhaserGame.scene.getScene('Game'); return { sx: Math.round(s.cameras.main.scrollX), sy: Math.round(s.cameras.main.scrollY) }; });
    await page.waitForTimeout(700);
    await page.screenshot({ path: `/home/user/llxcz/.shot/shop-dpr${dpr}-b.png` });
    const s2 = await page.evaluate(() => { const s = window.PhaserGame.scene.getScene('Game'); return { sx: Math.round(s.cameras.main.scrollX), sy: Math.round(s.cameras.main.scrollY) }; });
    console.log('dpr', dpr, 'cam', s1, '->', s2, 'drift', Math.abs(s1.sx-s2.sx)+Math.abs(s1.sy-s2.sy));
    await b.close();
  }
})();
