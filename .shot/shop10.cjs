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
  await page.waitForTimeout(120);
  const st = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    s.tweens.killAll();
    const found = [];
    const walk = (o, d) => {
      if (!o || d > 3) return;
      if (o.type === 'Text' && /不足/.test(o.text)) found.push({ x: Math.round(o.x), y: Math.round(o.y), a: o.alpha, v: o.visible, d: o.depth, inRoot: !!o.parentContainer });
      if (o.list) for (const c of o.list) walk(c, d + 1);
    };
    for (const c of s.children.list) walk(c, 0);
    for (const f of found) {}
    // 强制显示
    const walk2 = (o, d) => {
      if (!o || d > 3) return;
      if (o.type === 'Text' && /不足/.test(o.text)) { o.setAlpha(1).setVisible(true); if (o.parentContainer) o.parentContainer.setAlpha(1); else o.setAlpha(1); }
      if (o.list) for (const c of o.list) walk2(c, d + 1);
    };
    for (const c of s.children.list) walk2(c, 0);
    return found;
  });
  console.log(JSON.stringify(st));
  await page.waitForTimeout(120);
  await page.screenshot({ path: '/tmp/shop10.png' });
  await browser.close();
})();
