// 图鉴 · 法宝页截图（排查英文残留）
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => {
    window.PhaserGame.scene.start('Codex');
    const s = window.PhaserGame.scene.getScene('Codex');
    s.applyFilter('item');
    s.selectedIndex = 0;
    s.drawList();
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/home/user/llxcz/.shot/codex-item-0.png' });

  // 把当前所选条目的 details 打出来，直接看有没有英文
  const dump = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Codex');
    return s.filtered.slice(0, 12).map(e => ({ name: e.name, details: e.details }));
  });
  console.log(JSON.stringify(dump, null, 1));
  await b.close();
})();