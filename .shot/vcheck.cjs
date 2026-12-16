const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2400);
  await page.mouse.click(640, 418);
  await page.waitForTimeout(3600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.stats.spells.push(
      { id: 'shop_fire', element: 'fire', name: '火焰漩涡', trigger: 'auto', interval: 2, type: 'vortex', damageMul: 6, evolved: true },
      { id: 'shop_wood', element: 'wood', name: '青木长生诀', trigger: 'auto', interval: 5, type: 'aoe', damageKind: 'heal', value: 42 },
    );
    g.stats.spellStacks['shop_fire'] = 5; g.stats.spellStacks['shop_wood'] = 3;
    g.collectTreasure({ id: 't6', name: '镇岳神石', grade: 'heaven', element: 'earth', desc: '防御 +100；五行减伤 +40%', effect: { defenseAdd: 100, elementReduction: 0.4 } }, g.player.x, g.player.y);
    g.stats.treasures.push({ id: 'h5', name: '雷鸣指环', grade: 'human', element: 'none', desc: '普攻攻速 +12%', effect: { basicAttackSpeedMul: 1.12 } });
    g.stats.spiritTreasures = ['zhan_yan_luo', 'fu_cang_long'];
    g.level = 24; g.kills = 236; g.elapsed = 338; g.gemsCollected = 120;
    g.winRun();
  });
  await page.waitForTimeout(600);
  const saved = await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('lao_lei_save_v1'));
    const r = s.victoryLog[0];
    return { at: r.at, level: r.level, time: r.time, kills: r.kills, gems: r.gems, stats: r.stats, spells: r.spells };
  });
  console.log(JSON.stringify(saved, null, 1));
  await b.close();
})();
