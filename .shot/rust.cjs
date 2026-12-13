const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const p = s.player;
    for (let i = 0; i < 23; i++) p.onLevelUp();
    const stone = { id: 't5', name: '镇岳神石', grade: 'heaven', element: 'earth',
      desc: '', effect: { elementBonus: { earth: { damageMul: 1.66, rangeMul: 1.4 } }, defenseAdd: 100, elementReduction: 0.25 } };
    s.stats.equippedTreasures.length = 0;
    s.stats.equippedTreasures.push(stone, { ...stone });
    s.applyTreasurePassiveStats();
    const snap = (t) => ({ tag: t, base: p.defense.defense, extra: p.defense.extraDefense, total: +p.getDefenseTotal().toFixed(1), rust: p.rustStacks, immune: !!p.magicImmune });
    const r = [snap('2石无锈')];
    p.applyRust(1); r.push(snap('锈1层'));
    p.applyRust(1); r.push(snap('锈2层'));
    p.magicImmune = true; r.push(snap('锈2层+魔免'));
    p.magicImmune = false;
    p.clearRust(); r.push(snap('清锈后'));
    return r;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
