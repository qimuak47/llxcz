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

  const openShop = async (kind, name) => {
    await page.evaluate(() => {
      const g = window.PhaserGame.scene.getScene('Game');
      g.paused = false;
      g.coin = 999; g.karma = 500; g.stats.karma = 500;
      // 让蓝坊的「法术升阶」有内容：借升级系统按 id 施放三次三选一
      if (g.stats.spells.length === 0) {
        for (const id of ['shop_wood', 'shop_metal', 'shop_fire']) {
          const upg = g.levelUp && g.levelUp.upgradeById ? g.levelUp.upgradeById(id) : null;
          if (upg) g.levelUp.applyToPlayer(upg);
        }
      }
      g.shopTipCooldown = 0;
      g.shops.clear(true, true);
      g.shopSystem.spawnShop();
    });
    await page.waitForTimeout(2600); // 让「坊市现世」播报淡出
    const ok = await page.evaluate((kind) => {
      const g = window.PhaserGame.scene.getScene('Game');
      const shop = g.shops.getChildren()[0];
      if (!shop) return 'no-shop';
      if (kind === 'red') { shop.isSpecial = true; g.shopSystem.openSpecialShop(shop); }
      else if (kind === 'blue') { shop.isBlue = true; g.shopSystem.openBlueShop(shop); }
      else g.shopSystem.openShop(shop);
      return 'ok';
    }, kind);
    await page.waitForTimeout(1100);
    await page.screenshot({ path: `/home/user/llxcz/.shot/shop-${name}.png` });
    await page.evaluate(() => {
      const g = window.PhaserGame.scene.getScene('Game');
      if (g.upgradeOverlay) { g.upgradeOverlay.destroy(true); g.upgradeOverlay = undefined; }
      g.paused = false;
    });
    await page.waitForTimeout(500);
    return ok;
  };
  console.log('normal', await openShop('normal', 'normal'));
  console.log('red', await openShop('red', 'red'));
  console.log('blue', await openShop('blue', 'blue'));
  await b.close();
})();
