const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const pool = window.__pool || null;
    const r = {};
    // 通过实际施法读 freezeDuration
    const spell = {
      id: 'shop_water', element: 'water', name: '定身寒针',
      trigger: 'auto', interval: 1.5, type: 'freeze', damageMul: 2.0, value: 2.5,
    };
    s.stats.spells = [spell];
    s.stats.spellStacks = { shop_water: 1 };
    r.lv = {};
    const read = (lv) => {
      s.stats.spellStacks.shop_water = lv;
      s.spellEffects.applySpellEffects([]); // noop
      const plan = s.player.planSpellProbe ? null : null;
      // 用 castSpell 后的 projectile 字段
      s.spellProjectiles.clear(true, true);
      s.player.castSpell(spell, { source: 'auto' });
      const ps = s.spellProjectiles.getChildren();
      return ps.length ? +ps[0].freezeDuration.toFixed(2) : null;
    };
    for (let lv = 1; lv <= 8; lv++) r.lv[lv] = read(lv);
    return r;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
