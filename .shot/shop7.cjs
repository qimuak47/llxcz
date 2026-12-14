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
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    for (const o of s.children.list) {
      if (o.type === 'Container' && o.list?.some(k => k.type === 'Text' && /不足/.test(k.text))) { o.setDepth(900); o.setAlpha(1); o.y -= 120; }
    }
  });
  for (const t of [60, 120, 240, 480, 900, 1400]) {
    await page.waitForTimeout(t === 60 ? 60 : 0);
    const st = await page.evaluate(() => {
      const s = window.PhaserGame.scene.getScene('Game');
      const boxes = s.children.list.filter(o => o.type === 'Container' && o.list?.some(k => k.type === 'Text' && /不足/.test(k.text)));
      return boxes.map(b => ({ a: +b.alpha.toFixed(2), y: Math.round(b.y), vis: b.visible, active: b.active }));
    });
    console.log(t, JSON.stringify(st));
    if (t === 240) await page.screenshot({ path: '/tmp/shop7-240.png' });
  }
  await page.screenshot({ path: '/tmp/shop7.png' });
  await browser.close();
})();
