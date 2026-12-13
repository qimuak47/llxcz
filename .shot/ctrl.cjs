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
    const mk = (id, def) => ({ id, name: def.name, desc: '', rarity: 'epic', maxStacks: def.maxStacks ?? 8,
      effect: { unlockSpell: def } });
    const cases = {
      freeze: mk('shop_water', { id: 'shop_water', element: 'water', name: '定身寒针', trigger: 'auto', interval: 1.5, type: 'freeze', damageMul: 2.0, value: 2.5, valueScale: 'fixed' }),
      vine: mk('spell_vine', { id: 'vine', element: 'wood', name: '荆棘缠藤', trigger: 'auto', interval: 4.5, type: 'root', damageMul: 0.9, range: 220, value: 1.6, valueScale: 'fixed' }),
      thunder: mk('spell_thunder', { id: 'thunder', element: 'metal', name: '九霄雷引', trigger: 'auto', interval: 2.8, type: 'strike', damageMul: 1.7, range: 135, value: 1.0, valueScale: 'fixed' }),
    };
    const r = {};
    for (const [k, card] of Object.entries(cases)) {
      s.stats.spells = []; s.stats.spellStacks = {};
      s.upgradeOverlay?.destroy?.(true);
      r[k] = {};
      for (let lv = 1; lv <= 8; lv++) {
        try { s.levelUp.selectUpgrade(card); } catch (e) { r[k].err = String(e).slice(0, 60); break; }
        const sp = s.stats.spells.find(x => x.id === card.effect.unlockSpell.id);
        s.spellProjectiles.clear(true, true);
        s.player.castSpell(sp, { source: 'auto' });
        const ps = s.spellProjectiles.getChildren();
        r[k][lv] = { value: +sp.value.toFixed(2), field: ps[0] ? (ps[0].freezeDuration ?? ps[0].rootDuration ?? ps[0].stunDuration ?? 'n/a') : 'no-proj' };
      }
    }
    // 移速卡
    s.stats.moveSpeed = 200;
    s.upgradeOverlay?.destroy?.(true);
    s.levelUp.selectUpgrade({ id: 'move1', name: '御风而行', desc: '', rarity: 'common', maxStacks: 5, effect: { moveSpeedAdd: 30 } });
    r.moveSpeed = s.stats.moveSpeed;
    return r;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
