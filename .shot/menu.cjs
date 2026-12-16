const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForTimeout(2500);
  await page.screenshot({ path: '/home/user/llxcz/.shot/menu-new.png' });
  const info = await page.evaluate(() => {
    const g = window.PhaserGame;
    const active = g.scene.getScenes(true).map(s => s.scene.key);
    return { active };
  });
  console.log(JSON.stringify(info));
  await b.close();
})();
