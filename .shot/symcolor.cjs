const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(1500);
  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
    s.fx.emitFloatText(s.player.x, s.player.y - 40, '999', 0xffd54f, { size: 30, life: 3, vy: 0, symbol: '⚡', symbolColor: 0xff3d3d });
    const f = s.fx.floatTexts[s.fx.floatTexts.length - 1];
    return { color: f.sym?.style?.color, fill: f.sym?.style?._fill, txtColor: f.sym?.text, hasSym: !!f.sym };
  });
  console.log(JSON.stringify(out));
  await browser.close();
})();
