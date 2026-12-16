const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });

  // 全量扫描英文残留
  const bad = await page.evaluate(() => {
    window.PhaserGame.scene.start('Codex');
    const s = window.PhaserGame.scene.getScene('Codex');
    const out = [];
    for (const e of s.entries || []) for (const d of (e.details || []))
      if (/[A-Za-z]{2,}/.test(d)) out.push(e.category + ' ' + e.name + ' | ' + d);
    return out;
  });
  console.log('ENGLISH LEFT:', JSON.stringify(bad, null, 1));

  // 法宝页：灭世雷劫
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Codex');
    s.applyFilter('item');
    s.selectedIndex = s.filtered.findIndex(e => e.name === '灭世雷劫');
    s.drawList();
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/home/user/llxcz/.shot/codex-treasure.png' });

  // 法术页：定身寒针
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Codex');
    s.applyFilter('spell');
    s.selectedIndex = s.filtered.findIndex(e => e.name === '定身寒针');
    s.drawList();
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/home/user/llxcz/.shot/codex-spell.png' });
  await b.close();
})();
