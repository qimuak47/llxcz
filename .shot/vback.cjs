const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.getScene('MenuCinematic').showRecords());
  await page.waitForTimeout(300);
  await page.mouse.click(440, 316);
  await page.waitForTimeout(300);
  await page.mouse.click(640, 638); // 返回
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/home/user/llxcz/.shot/vback.png' });
  await b.close();
})();
