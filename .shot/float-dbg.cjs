const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
    s.resumeGame();
    s.fx.emitFloatText(s.player.x, s.player.y - 40, '1200', 0xffd54f, { size: 30, life: 20, vy: 0, symbol: '⚡', symbolColor: 0xff3d3d });
    s.paused = true;
  });
  await page.waitForTimeout(600);
  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const f = s.fx.floatTexts[s.fx.floatTexts.length - 1];
    const cam = s.cameras.main;
    return {
      txt: { x: f.txt.x, y: f.txt.y, w: f.txt.width, dw: f.txt.displayWidth, sx: f.txt.scaleX, ox: f.txt.originX },
      sym: f.sym ? { x: f.sym.x, y: f.sym.y, w: f.sym.width, dw: f.sym.displayWidth, sx: f.sym.scaleX } : null,
      zoom: cam.zoom,
    };
  });
  console.log(JSON.stringify(out));
  await browser.close();
})();
