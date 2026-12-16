const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2300);
  await page.mouse.click(640, 418);
  await page.waitForTimeout(3600);
  const shot = async (name, fn) => {
    await page.evaluate(fn);
    await page.waitForTimeout(800);
    await page.screenshot({ path: `/home/user/llxcz/.shot/${name}.png` });
    await page.evaluate(() => {
      const ui = window.PhaserGame.scene.getScene('UI');
      ['statsFrame','treasureFrame','spiritFrame','damageFrame'].forEach(k => { try { ui[k] && ui[k].close(); } catch (e) {} });
      const g = window.PhaserGame.scene.getScene('Game');
      if (g.upgradeOverlay) { g.upgradeOverlay.destroy(true); g.upgradeOverlay = undefined; }
      g.paused = false; ui.paused = false;
    });
    await page.waitForTimeout(300);
  };
  await shot('ui-spirit', () => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.stats.spiritTreasures = ['zhan_yan_luo', 'bu_gu_po_fa', 'fu_cang_long'];
    window.PhaserGame.scene.getScene('UI').showSpiritTreasurePanel();
  });
  await shot('ui-stats', () => window.PhaserGame.scene.getScene('UI').showStatsPanel());
  await shot('ui-treasure', () => window.PhaserGame.scene.getScene('UI').showTreasurePanel());
  await shot('ui-damage', () => window.PhaserGame.scene.getScene('UI').showDamagePanel());
  await shot('ui-shop-normal', () => {
    const g = window.PhaserGame.scene.getScene('Game');
    const shop = g.shopSystem.spawnShop();
    g.shopSystem.openShop(shop);
  });
  await b.close();
})();
