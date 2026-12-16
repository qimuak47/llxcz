const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  const dump = await page.evaluate(() => {
    window.PhaserGame.scene.start('Codex');
    const s = window.PhaserGame.scene.getScene('Codex');
    const all = s.entries || [];
    const bad = [];
    for (const e of all) {
      for (const d of (e.details || [])) {
        if (/[A-Za-z]{2,}/.test(d)) bad.push({ cat: e.category, name: e.name, line: d });
      }
    }
    return { total: all.length, bad };
  });
  console.log(JSON.stringify(dump, null, 1));
  await b.close();
})();
