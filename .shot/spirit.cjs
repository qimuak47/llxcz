const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2300);
  await page.mouse.click(640, 418);
  await page.waitForTimeout(3600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const ui = window.PhaserGame.scene.getScene('UI');
    g.paused = false;
    g.stats.spiritTreasures = ['zhan_yan_luo', 'bu_gu_po_fa', 'fu_cang_long'];
    ui.showSpiritTreasurePanel();
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/home/user/llxcz/.shot/spirit-before.png' });
  await b.close();
})();
