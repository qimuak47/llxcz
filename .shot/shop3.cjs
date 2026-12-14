const { chromium } = require('playwright');
(async () => {
  const portrait = process.env.VP === 'portrait';
  const size = portrait ? { width: 420, height: 800 } : { width: 1280, height: 720 };
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: size });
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
  await page.mouse.click(portrait ? 210 : 400, portrait ? 265 : 360);
  await page.waitForTimeout(200);
  const st = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const root = s.upgradeOverlay;
    const cam = s.cameras.main;
    const tips = root.list.filter(c => c.type === 'Container' && c.list?.some(k => k.type === 'Text' && /不足/.test(k.text)))
      .map(c => ({ x: Math.round(c.x), y: Math.round(c.y), a: c.alpha, kids: c.list.map(k => ({ t: k.type, w: k.width, h: k.height, cmd: k.commandBuffer?.length, a: k.alpha, v: k.visible, rf: k.renderFlags })) }));
    const idx = root.list.length;
    const tip = root.list[root.list.length - 1];
    const dbg = { scroll: [Math.round(cam.scrollX), Math.round(cam.scrollY)], zoom: cam.zoom,
      tipWorld: [Math.round(tip.x), Math.round(tip.y)],
      tipScreen: [Math.round((tip.x - cam.scrollX) * cam.zoom), Math.round((tip.y - cam.scrollY) * cam.zoom)],
      alpha: tip.alpha, vis: tip.visible,
      kids: tip.list.map(k => ({ t: k.type, a: k.alpha, v: k.visible, x: Math.round(k.x), y: Math.round(k.y), w: k.width, h: k.height, cmd: k.commandBuffer ? k.commandBuffer.length : -1, scale: k.scaleX })),
      tipScale: tip.scaleX };
    const list = root.list.map((c, i) => ({ i, type: c.type, x: Math.round(c.x), y: Math.round(c.y), a: +c.alpha.toFixed(2), v: c.visible, kids: c.list ? c.list.length : 0, txt: c.list && c.list.filter(k => k.type === 'Text').map(k => k.text).join('|').slice(0, 30) }));
    return { tips: JSON.parse(JSON.stringify(tips)), total: idx };
  });
  await page.screenshot({ path: `/tmp/shop3-${process.env.VP || 'land'}.png` });
  console.log(JSON.stringify(st, null, 1));
  await browser.close();
})();
