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
    const snap = (label) => ({
      label,
      total: p.getDefenseTotal(),
      defBase: p.defense.defense,
      extra: p.defense.extraDefense,
      temp: p.defense.tempDefense,
      statsDefenseAdd: s.stats.defenseAdd,
      treasureBonusGetter: p.treasureDefenseBonus,
      level: s.stats.level ?? p.level,
    });
    const r = [snap('开局')];
    const stone = { id: 't5', name: '镇岳神石', grade: 'heaven', element: 'earth',
      desc: '', effect: { elementBonus: { earth: { damageMul: 1.66, rangeMul: 1.4 } }, defenseAdd: 100, elementReduction: 0.25 } };
    s.stats.equippedTreasures.push(stone);
    s.applyTreasurePassiveStats();
    r.push(snap('1件'));
    s.stats.equippedTreasures.push({ ...stone });
    s.applyTreasurePassiveStats();
    r.push(snap('2件'));
    // 再连跑几帧重算（模拟 update 每帧）
    for (let i = 0; i < 5; i++) s.applyTreasurePassiveStats();
    r.push(snap('2件+5次重算'));
    // 模拟「进坊市」：开一个坊市暂停再恢复
    return r;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
