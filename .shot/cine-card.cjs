const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2300);
  await page.mouse.click(400, 418);          // 选掉天意馈赠
  await page.waitForTimeout(1000);
  // 触发三选一
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.showUpgradeChoices();
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/home/user/llxcz/.shot/cine-upgrade.png' });
  await b.close();
})();
