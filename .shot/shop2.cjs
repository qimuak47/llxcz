const { chromium } = require('playwright');
(async () => {
  const portrait = process.env.VP === 'portrait';
  const size = portrait ? { width: 420, height: 800 } : { width: 1280, height: 720 };
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: size });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    s.paused = false; s.coin = 20; s.shopCost = 12;
    s.shopSystem.openShop({ x: s.player.x, y: s.player.y, used: false, destroy(){} });
  });
  await page.waitForTimeout(700);
  await page.evaluate(() => { window.PhaserGame.scene.getScene('Game').coin = 3; });
  // 真实鼠标点第一张卡
  await page.mouse.click(portrait ? 210 : 400, portrait ? 265 : 360);
  await page.waitForTimeout(350);
  await page.screenshot({ path: `/tmp/shop2b-${process.env.VP || 'land'}.png` });
  await page.screenshot({ path: `/tmp/shop2-${process.env.VP || 'land'}.png` });
  const st = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    return { coin: s.coin, paused: s.paused };
  });
  console.log(JSON.stringify(st));
  await browser.close();
})();
