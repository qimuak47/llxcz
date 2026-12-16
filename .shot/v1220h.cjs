const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2000);
  await page.mouse.click(400, 418);
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const ui = window.PhaserGame.scene.getScene('UI');
    g.paused = false;
    g.stats.desperateDamageAdd = 80;
    g.player.hp = g.stats.maxHp;      // 先满血开面板
    ui.showStatsPanel();
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-stats-full.png' });
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const ui = window.PhaserGame.scene.getScene('UI');
    g.player.hp = Math.floor(g.stats.maxHp * 0.4);
    ui.closeStatsPanel ? ui.closeStatsPanel() : null;
    ui.showStatsPanel();
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-stats-low.png' });
  await b.close();
})();
