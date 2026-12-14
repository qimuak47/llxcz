const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    s.paused = false; s.coin = 20; s.shopCost = 12;
    s.shopSystem.openShop({ x: s.player.x, y: s.player.y, used: false, destroy(){} });
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.PhaserGame.scene.getScene('Game').coin = 3; });
  await page.mouse.click(400, 360);
  await page.waitForTimeout(150);
  const r = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const cam = s.cameras.main;
    // 在提示同一坐标放一个亮青条
    s.add.rectangle(1440, 956, 200, 40, 0x00ffff, 1).setDepth(151);
    return { scroll: [cam.scrollX, cam.scrollY], zoom: cam.zoom, tipExists: !!s.children.list.find(o => o.type === 'Container' && o.list?.some(k => k.type === 'Text' && /不足/.test(k.text))) };
  });
  console.log(JSON.stringify(r));
  await page.waitForTimeout(80);
  await page.screenshot({ path: '/tmp/shop9.png' });
  await browser.close();
})();
