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
    // 升到 Lv24
    for (let i = 0; i < 23; i++) p.onLevelUp();
    const stone = { id: 't5', name: '镇岳神石', grade: 'heaven', element: 'earth',
      desc: '', effect: { elementBonus: { earth: { damageMul: 1.66, rangeMul: 1.4 } }, defenseAdd: 100, elementReduction: 0.25 } };
    s.stats.equippedTreasures.length = 0;
    s.applyTreasurePassiveStats();
    const r = { lv: { base: p.defense.defense, extra: p.defense.extraDefense, total: p.getDefenseTotal(), defAdd: s.stats.defenseAdd } };
    s.stats.equippedTreasures.push(stone, { ...stone });
    s.applyTreasurePassiveStats();
    r.two = { base: p.defense.defense, extra: p.defense.extraDefense, total: p.getDefenseTotal(), defAdd: s.stats.defenseAdd };
    // 每帧重算 60 次
    for (let i = 0; i < 60; i++) s.applyTreasurePassiveStats();
    r.after60 = { extra: p.defense.extraDefense, total: p.getDefenseTotal() };
    // 拿一张防御卡（+10）
    const card = { id: 'def_test', name: '防御', desc: '', rarity: 'common', maxStacks: 99, effect: { defenseAdd: 10 } };
    s.stats.defenseAdd; // noop
    const upg = { id: 'def', name: '铁皮', desc: '', rarity: 'common', maxStacks: 9, effect: { defenseAdd: 10 } };
    const mod = s.levelUp.constructor; // 不必
    // 直接调 applyUpgrade 的等价路径：用场景导入的函数不可得，改成手动模拟 stats
    return r;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
