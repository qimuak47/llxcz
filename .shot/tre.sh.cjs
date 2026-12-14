const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2200);
  const r = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
    s.resumeGame(); s.paused = false;
    const ts = s.treasureSystem;
    const keys = Object.keys(ts || {});
    const all = ts && typeof ts.all === 'function' ? ts.all() : null;
    if (!all) return { keys };
    const t5 = all.find(t => t.id === 't5');
    const t1 = all.find(t => t.id === 't1');
    s.collectTreasure(t5, s.player.x, s.player.y);
    s.collectTreasure(t1, s.player.x, s.player.y);
    return {
      t5: { el: t5.effect.elementReduction, desc: t5.desc },
      t1: { regen: t1.effect.hpRegenAdd, desc: t1.desc },
      elemReductionBonus: s.player.treasureElementReductionBonus,
      hpRegen: s.stats.hpRegen,
    };
  });
  console.log(JSON.stringify(r, null, 1));
  await browser.close();
})();
