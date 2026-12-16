const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2400);
  await page.mouse.click(640, 418);
  await page.waitForTimeout(3600);

  const prep = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    // 三个五行法术
    const seed = [
      { id: 'shop_fire', element: 'fire', name: '火焰漩涡', trigger: 'auto', interval: 2, type: 'vortex', damageMul: 6, evolved: true },
      { id: 'shop_wood', element: 'wood', name: '青木长生诀', trigger: 'auto', interval: 5, type: 'aoe', damageKind: 'heal', value: 42 },
      { id: 'shop_water', element: 'water', name: '定身寒针', trigger: 'auto', interval: 1.5, type: 'projectile', damageMul: 5 },
    ];
    for (const s of seed) g.stats.spells.push(s);
    g.stats.spellStacks['shop_fire'] = 5;
    g.stats.spellStacks['shop_wood'] = 3;
    g.stats.spellStacks['shop_water'] = 2;
    // 法宝
    g.collectTreasure({ id: 't6', name: '镇岳神石', grade: 'heaven', element: 'earth', desc: '防御 +100；五行减伤 +40%', effect: { defenseAdd: 100, elementReduction: 0.4 } }, g.player.x, g.player.y);
    g.collectTreasure({ id: 'm1', name: '猪鲜剑', grade: 'mortal', element: 'none', desc: '基础伤害 +10；每次击杀有 0.6% 几率碎裂', effect: { damageAdd: 10, shatterOnKillChance: 0.006 } }, g.player.x, g.player.y);
    g.stats.treasures.push({ id: 'h5', name: '雷鸣指环', grade: 'human', element: 'none', desc: '普攻攻速 +12%', effect: { basicAttackSpeedMul: 1.12 } });
    g.stats.spiritTreasures = ['zhan_yan_luo', 'fu_cang_long'];
    g.level = 24; g.kills = 236; g.elapsed = 338; g.gemsCollected = 120;
    return g.stats.spells.length;
  });
  console.log('spells', prep);

  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.winRun();
  });
  await page.waitForTimeout(2200);
  await page.screenshot({ path: '/home/user/llxcz/.shot/victory-gameover.png' });
  const saved = await page.evaluate(() => {
    const raw = localStorage.getItem('lao_lei_save_v1');
    const s = JSON.parse(raw);
    return { keys: Object.keys(s), vlen: s.victoryLog && s.victoryLog.length, rec: s.victoryLog && s.victoryLog[0] };
  });
  console.log(JSON.stringify(saved, null, 1).slice(0, 2500));
  await b.close();
})();
