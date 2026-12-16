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

  // 先在三家普通坊市里买法术，凑出「法术升阶」列表
  for (let round = 0; round < 3; round++) {
    await page.evaluate(() => {
      const g = window.PhaserGame.scene.getScene('Game');
      g.paused = false; g.coin = 999; g.shopTipCooldown = 0;
      if (g.upgradeOverlay) { g.upgradeOverlay.destroy(true); g.upgradeOverlay = undefined; }
      g.shops.clear(true, true);
      g.shopSystem.spawnShop();
    });
    await page.waitForTimeout(400);
    await page.evaluate(() => {
      const g = window.PhaserGame.scene.getScene('Game');
      g.shopSystem.openShop(g.shops.getChildren()[0]);
    });
    await page.waitForTimeout(500);
    await page.mouse.click(400, 420);   // 第一张商品卡
    await page.waitForTimeout(500);
    await page.evaluate(() => {
      const g = window.PhaserGame.scene.getScene('Game');
      if (g.upgradeOverlay) { g.upgradeOverlay.destroy(true); g.upgradeOverlay = undefined; }
      g.paused = false;
    });
  }
  const spells = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    return g.stats.spells.map(s => s.name + '(' + (g.stats.spellStacks[s.id] ?? 1) + ')');
  });
  console.log('spells', spells.join(','));

  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.paused = false; g.karma = 500; g.stats.karma = 500;
    if (g.upgradeOverlay) { g.upgradeOverlay.destroy(true); g.upgradeOverlay = undefined; }
    g.shops.clear(true, true);
    g.shopSystem.spawnShop();
  });
  await page.waitForTimeout(2600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const shop = g.shops.getChildren()[0];
    shop.isBlue = true;
    g.shopSystem.openBlueShop(shop);
  });
  await page.waitForTimeout(1100);
  await page.screenshot({ path: '/home/user/llxcz/.shot/shop-blue.png' });
  await b.close();
})();
