const { chromium } = require('playwright');
const W = +process.argv[2] || 1280, H = +process.argv[3] || 800;
const tag = process.argv[4] || 'd';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  // 注入两条胜利记录
  await page.evaluate(() => {
    const mk = (k, i) => {
      const d = new Date(Date.now() - i * 86400000);
      return {
        at: d.getTime(), level: 24 - i * 2, time: 338 + i * 40, kills: 236 - i * 30, gems: 120,
        stats: { hp: 870, maxHp: 870, shieldEarth: 60, shieldFire: 0, shieldVoid: 0, defense: 443, damage: 171, basicAttackDamage: 400, attackSpeed: 1.9, critChance: 0.05, moveSpeed: 225, hpRegen: 61, elementReduction: 0.67, statusResistance: 0.25 },
        spells: [
          { id: 'shop_fire', name: '火焰漩涡', element: 'fire', stacks: 8, cap: 8, evolved: true, valueLabel: '伤害 479' },
          { id: 'shop_metal_fan', name: '千机飞刃', element: 'metal', stacks: 8, cap: 8, evolved: true, valueLabel: '伤害 1918' },
          { id: 'shop_wood', name: '青木长生诀', element: 'wood', stacks: 4, cap: 8, evolved: false, valueLabel: '治疗 48' },
          { id: 'shop_water', name: '定身寒针', element: 'water', stacks: 5, cap: 8, evolved: false, valueLabel: '伤害 1895' },
          { id: 'shop_earth', name: '厚土壁垒', element: 'earth', stacks: 4, cap: 8, evolved: false, valueLabel: '护盾' },
        ],
        treasures: [
          { id: 't6', name: '镇岳神石', grade: 'heaven', element: 'earth', desc: '防御 +100；五行减伤 +40%', equipped: true },
          { id: 't7', name: '诛仙金锋', grade: 'heaven', element: 'metal', desc: '金行法术伤害 +25%', equipped: true },
          { id: 't8', name: '玄冰寒玉', grade: 'earth', element: 'water', desc: '水行法术频率 +15%', equipped: false },
        ],
        spiritTreasures: [
          { id: 'zhan_yan_luo', name: '斩阎罗', desc: '所有法术伤害 +20%，普攻伤害 +30%' },
          { id: 'fu_cang_long', name: '缚苍龙', desc: '状态抗性 +20%' },
        ],
        damage: {
          total: 1234560, basic: 423100, spell: 612340, treasure: 152000, spirit: 38120, other: 9000,
          details: {
            basic: [ { key: 'arc', label: '开火电弧', value: 300000, boss: 180000, nonBoss: 120000 }, { key: 'melee', label: '普攻', value: 123100, boss: 70000, nonBoss: 53100 } ],
            spell: [
              { key: 'shop_fire', label: '火焰漩涡', level: 8, value: 260000, boss: 150000, nonBoss: 110000 },
              { key: 'shop_metal_fan', label: '千机飞刃', level: 8, value: 220000, boss: 140000, nonBoss: 80000 },
              { key: 'shop_water', label: '定身寒针', level: 5, value: 132340, boss: 90000, nonBoss: 42340 },
            ],
            treasure: [ { key: 't7', label: '诛仙金锋', value: 152000, boss: 90000, nonBoss: 62000 } ],
            spirit: [ { key: 'zhan_yan_luo', label: '斩阎罗', value: 38120, boss: 38120, nonBoss: 0 } ],
            other: [ { key: 'chain', label: '雷链', value: 9000, boss: 5000, nonBoss: 4000 } ],
          },
          byTarget: { boss: { total: 763120, basic: 250000, spell: 380000, treasure: 90000, spirit: 38120, other: 5000 }, nonBoss: { total: 471440, basic: 173100, spell: 232340, treasure: 62000, spirit: 0, other: 4000 } },
        },
      };
    };
    localStorage.setItem('lao_lei_save_v1', JSON.stringify({
      totalKills: 5200, totalRuns: 31, bestLevel: 24, bestTime: 338, totalGems: 3120,
      arenaBestWave: 12, arenaRuns: 3, arenaWins: 1, arenaKills: 200, deathLog: [
        { at: Date.now() - 3600000, level: 18, time: 290, kills: 180, cause: '被 木行游龙 击败' },
      ], lastSaved: Date.now(),
      victoryLog: [mk(0, 0), mk(1, 1)],
    }));
  });
  await page.reload();
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.waitForTimeout(1800);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-menu.png` });
  await page.evaluate(() => { const s = window.PhaserGame.scene.getScene('MenuCinematic'); s.showRecords(); });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-records.png` });
  await page.evaluate(() => { const s = window.PhaserGame.scene.getScene('MenuCinematic'); s.showVictoryLog(0, 0); });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-v-stats.png` });
  await page.evaluate(() => { window.PhaserGame.scene.getScene('MenuCinematic').showVictoryLog(0, 1); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-v-spells.png` });
  await page.evaluate(() => { window.PhaserGame.scene.getScene('MenuCinematic').showVictoryLog(0, 2); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-v-build.png` });
  await page.evaluate(() => { window.PhaserGame.scene.getScene('MenuCinematic').showVictoryLog(0, 3); });
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-v-dmg.png` });
  await b.close();
})();
