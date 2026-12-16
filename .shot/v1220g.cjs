const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2000);
  await page.mouse.click(400, 418);
  await page.waitForTimeout(1200);
  const r = await page.evaluate(async () => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.paused = false;
    g.stats.desperateDamageAdd = 80;
    g.player.hp = g.stats.maxHp;
    await new Promise(r => setTimeout(r, 200));
    const a = { paused: g.paused, dmg: g.stats.desperateDamage, hp: g.player.hp, max: g.stats.maxHp };
    g.player.hp = Math.floor(g.stats.maxHp * 0.4);
    await new Promise(r => setTimeout(r, 200));
    const b2 = { paused: g.paused, dmg: g.stats.desperateDamage, hp: g.player.hp };
    return { a, b2 };
  });
  console.log(JSON.stringify(r));
  await b.close();
})();
