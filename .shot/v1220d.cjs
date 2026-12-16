const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2500);
  const st = await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    const g = window.PhaserGame.scene.getScene('Game');
    return { uiActive: ui && ui.scene.isActive(), gift: !!g.giftOverlay, paused: g.paused };
  });
  console.log(JSON.stringify(st));
  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-hud.png' });
  await b.close();
})();
