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
  await page.waitForTimeout(300);
  const probe = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const r = s.add.rectangle(1440, 956, 200, 40, 0xff0000, 1).setDepth(150);
    const t = s.add.text(1440, 900, '测试文字', { fontFamily: 'Microsoft YaHei', fontSize: '24px', color: '#00ff00' }).setDepth(150).setOrigin(0.5);
    return { r: !!r, t: !!t };
  });
  console.log(JSON.stringify(probe));
  await page.waitForTimeout(200);
  await page.screenshot({ path: '/tmp/shop6b.png' });
  const st = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const found = [];
    const walk = (o, depth) => {
      if (!o || depth > 4) return;
      if (o.type === 'Text' && /不足/.test(o.text)) found.push({ at: 'text', x: Math.round(o.x), y: Math.round(o.y), a: o.alpha, d: o.depth });
      if (o.type === 'Container' && o.list) {
        if (o.list.some(k => k.type === 'Text' && /不足/.test(k.text))) found.push({ at: 'container', x: Math.round(o.x), y: Math.round(o.y), a: o.alpha, d: o.depth, vis: o.visible });
      }
      if (o.list) for (const c of o.list) walk(c, depth + 1);
    };
    for (const c of s.children.list) walk(c, 0);
    return { found, coin: s.coin };
  });
  console.log(JSON.stringify(st));
  await page.screenshot({ path: '/tmp/shop6.png' });
  await browser.close();
})();
