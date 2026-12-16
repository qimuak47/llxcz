const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => {
    localStorage.setItem('lao_lei_save_v1', JSON.stringify({
      totalKills: 5200, totalRuns: 31, bestLevel: 24, bestTime: 338, totalGems: 3120,
      arenaBestWave: 12, arenaRuns: 3, arenaWins: 1, arenaKills: 200, deathLog: [], lastSaved: Date.now(),
      victoryLog: [{ at: Date.now(), level: 24, time: 338, kills: 236, gems: 120,
        stats: { hp: 870, maxHp: 870, shieldEarth: 0, shieldFire: 0, shieldVoid: 0, defense: 443, damage: 171, basicAttackDamage: 400, attackSpeed: 1.9, critChance: 0.05, moveSpeed: 225, hpRegen: 61, elementReduction: 0.67, statusResistance: 0.25 },
        spells: [], treasures: [], spiritTreasures: [],
        damage: { total: 0, basic: 0, spell: 0, treasure: 0, spirit: 0, other: 0, details: { basic: [], spell: [], treasure: [], spirit: [], other: [] }, byTarget: { boss: { total: 0, basic: 0, spell: 0, treasure: 0, spirit: 0, other: 0 }, nonBoss: { total: 0, basic: 0, spell: 0, treasure: 0, spirit: 0, other: 0 } } } }],
    }));
  });
  await page.reload();
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.waitForTimeout(1800);
  await page.evaluate(() => window.PhaserGame.scene.getScene('MenuCinematic').showRecords());
  await page.waitForTimeout(400);
  await page.mouse.click(440, 316); // 胜利次数
  await page.waitForTimeout(400);
  await page.screenshot({ path: '/home/user/llxcz/.shot/vclick-1.png' });
  // 空态：空记录页（伤害统计空态也可以看）
  await page.evaluate(() => window.PhaserGame.scene.getScene('MenuCinematic').showVictoryLog(0, 3));
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/home/user/llxcz/.shot/vclick-empty.png' });
  await b.close();
})();
