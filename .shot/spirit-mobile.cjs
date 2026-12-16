const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 400, height: 860 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2400);
  await page.mouse.click(200, 470);   // 天意馈赠选一张
  await page.waitForTimeout(3600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.stats.spiritTreasures = ['zhan_yan_luo','bu_gu_po_fa','fu_cang_long'];
    window.PhaserGame.scene.getScene('UI').showSpiritTreasurePanel();
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/home/user/llxcz/.shot/m-spirit.png' });
  const info = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    return { hasUi: !!g.ui };
  });
  console.log(JSON.stringify(info));
  await b.close();
})();
