const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html?envoylog=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const cx = s.player.x + 200, cy = s.player.y;
    s.events.emit('spawn-fire-vortex', cx, cy, 120, 600, 0, true, 'shop_fire', '火焰漩涡');
    const target = new window.Phaser.Math.Vector2(cx, cy);
    const tally = (n) => {
      let crit = 0, total = 0;
      for (let i = 0; i < n; i++) {
        s.spellProjectiles.clear(true, true);
        s.projectiles.clear(true, true);
        s.player.fireLightning(target);
        for (const p of s.projectiles.getChildren()) { total++; if (p.critHit) crit++; }
      }
      return { total, crit, rate: +(crit / total).toFixed(3) };
    };
    // 先清掉场上可能存在的其它漩涡
    for (const v of s.fireVortices.getChildren().slice()) if (v !== undefined) { /* keep */ }
    const inside = tally(300);
    for (const v of s.fireVortices.getChildren().slice()) v.destroy();
    const outside = tally(300);
    // 法术（九霄雷引 走 strike，改成庚金剑气 projectile 观察伤害倍率）
    return { inside, outside, bonus: s.critChanceBonusAt(cx, cy), critBase: s.stats.critChance };
  });
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})();
