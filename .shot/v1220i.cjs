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
    g.paused = false;
    g.stats.desperateDamageAdd = 80;
    g.player.hp = Math.floor(g.stats.maxHp * 0.4);
  });
  await page.waitForTimeout(400);       // 让 updateDesperateBonus 写入
  const dmg = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    window.PhaserGame.scene.getScene('UI').showStatsPanel();
    return g.stats.desperateDamage;
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-stats-low.png' });
  console.log('desperateDamage=', dmg);
  await b.close();
})();
