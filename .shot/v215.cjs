const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html?envoylog=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(3000);

  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const r = {};
    const setDef = (obj, v) => { if (typeof obj.defense === 'number') obj.defense = v; else { obj.defense.defense = v; obj.defense.tempDefense = 0; obj.defense.extraDefense = 0; } };

    const def = {
      id: 'metal', element: 'metal', name: '庚金剑气',
      trigger: 'auto', interval: 3, type: 'projectile',
      damageMul: 2.2, poisonRatio: 0.03, duration: 2, durationPerStack: 1,
    };
    s.stats.spells.push(def);
    s.stats.spellStacks.metal = 1;
    const baseBasicMul = s.player.treasureBasicAttackDamageMul;

    const sample = () => {
      let min = Infinity;
      for (let i = 0; i < 24; i++) {
        s.spellProjectiles.clear(true, true);
        s.player.castSpell(def, { source: 'auto' });
        for (const p of s.spellProjectiles.getChildren()) min = Math.min(min, p.damage);
      }
      return +min.toFixed(2);
    };
    // 先清掉可能已存在的灵宝
    s.stats.spiritTreasures.length = 0;
    s.applyTreasurePassiveStats();
    const dmgBefore = sample();

    // 买斩阎罗（走真实购买路径）
    s.stats.karma = 5000;
    s.buySpiritTreasure('zhan_yan_luo');
    s.applyTreasurePassiveStats();
    const dmgAfter = sample();
    r.zhanYanLuo = {
      spellBase: dmgBefore, spellAfter: dmgAfter, spellRatio: +(dmgAfter / dmgBefore).toFixed(3),
      basicMulBefore: baseBasicMul, basicMulAfter: +s.player.treasureBasicAttackDamageMul.toFixed(3),
    };

    // 缚苍龙：状态抗性
    const hpBefore = s.stats.maxHp;
    s.buySpiritTreasure('bu_gu_po_fa');
    r.buGuPoFa = { maxHpGain: s.stats.maxHp - hpBefore };
    s.stats.upgradeStatusResistance = 0;
    s.buySpiritTreasure('fu_cang_long');
    s.applyTreasurePassiveStats();
    r.fuCangLong = { statusResistance: +s.stats.statusResistance.toFixed(3) };

    // 中毒穿透末法魔化 + 防御
    const e = s.enemies.getChildren().filter(x => x.active && !x.isDead)[0];
    if (e) {
      setDef(e, 26);
      e.magicDesolation = true;
      e.maxHp = 900000; e.hp = 900000;
      const b = e.hp;
      e.takeDamage(100, true, false, { ignoreDefense: true, ignoreDesolation: true });
      const pierced = +(b - e.hp).toFixed(2);
      const b2 = e.hp;
      e.takeDamage(100, true, false, {});
      const normal = +(b2 - e.hp).toFixed(2);
      r.poisonPierce = { ignoreAll: pierced, normal, expectNormal: 100 * 0.08 - 26 };
    }
    return r;
  });
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})();
