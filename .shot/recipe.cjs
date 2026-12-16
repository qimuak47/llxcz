const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  const out = await page.evaluate(() => {
    window.PhaserGame.scene.start('Codex');
    const s = window.PhaserGame.scene.getScene('Codex');
    const e = (s.entries || []).find(x => x.name === '万灵宝匣');
    const up = (s.entries || []).find(x => x.name === '造化玉碟');
    return { box: e && e.details, jade: up && up.details };
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
