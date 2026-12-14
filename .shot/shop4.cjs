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
  await page.waitForTimeout(200);
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const root = s.upgradeOverlay;
    const tip = root.list[root.list.length - 1];
    tip.y -= 400; tip.x = 1440;                     // 抬到卡片中部，看是"没画"还是"被压"
    tip.setAlpha(1);
  });
  await page.waitForTimeout(150);
  const info = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const root = s.upgradeOverlay;
    const tip = root.list[root.list.length - 1];
    return { y: tip.y, a: tip.alpha, v: tip.visible, parent: tip.parentContainer === root, mask: !!tip.mask, blend: tip.blendMode, hasMask: !!root.mask };
  });
  console.log(JSON.stringify(info));
  await page.screenshot({ path: '/tmp/shop4-land.png' });
  await browser.close();
})();
