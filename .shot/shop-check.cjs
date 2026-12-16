const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2300);
  await page.mouse.click(460, 418);
  await page.waitForTimeout(900);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    if (g.giftOverlay) { g.giftOverlay.destroy(true); g.giftOverlay = undefined; g.paused = false; }
    const shop = g.shopSystem.spawnShop();
    g.shopSystem.openShop(shop);
  });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: '/home/user/llxcz/.shot/shop-old-style.png' });
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.shopSystem.closeShop && g.shopSystem.closeShop();
    g.resumeGame && g.resumeGame();
    g.showTribulationReward();
  });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: '/home/user/llxcz/.shot/cine-tribulation.png' });
  await b.close();
})();
