const { chromium, devices } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2600);
  await page.screenshot({ path: '/home/user/llxcz/.shot/m-gift.png' });
  await page.mouse.click(200, 470);
  await page.waitForTimeout(3600);

  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.paused = false; g.coin = 999; g.shopTipCooldown = 0;
    g.shops.clear(true, true);
    g.shopSystem.spawnShop();
  });
  await page.waitForTimeout(2600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.shopSystem.openShop(g.shops.getChildren()[0]);
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/home/user/llxcz/.shot/m-shop.png' });
  await b.close();
})();
