const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  for (const [w, h, tag] of [[1280, 800, 'desk'], [430, 860, 'mobile']]) {
    const page = await b.newPage({ viewport: { width: w, height: h } });
    page.on('pageerror', e => console.log('PAGEERR', e.message));
    await page.goto('file:///home/user/llxcz/dist/index.html');
    await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
    await page.evaluate(() => window.PhaserGame.scene.start('Game'));
    await page.waitForTimeout(2300);
    await page.mouse.click(Math.round(w / 2) - 180, Math.round(h * 0.52));
    await page.waitForTimeout(3600);
    await page.evaluate(() => {
      const g = window.PhaserGame.scene.getScene('Game');
      if (g.giftOverlay) { g.giftOverlay.destroy(true); g.giftOverlay = undefined; g.paused = false; }
      g.showUpgradeChoices();
    });
    await page.waitForTimeout(900);
    // hover 第一张卡
    await page.mouse.move(Math.round(w / 2) - 250, Math.round(h * 0.6));
    await page.waitForTimeout(400);
    await page.screenshot({ path: `/home/user/llxcz/.shot/cine-${tag}.png` });
    await page.close();
  }
  await b.close();
})();
