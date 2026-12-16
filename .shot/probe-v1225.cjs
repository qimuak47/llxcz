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
  const out = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const res = {};
    // 1) 护盾上限
    const oldHp = g.stats.maxHp;
    g.stats.maxHp = 1000;
    g.player.setEarthShield(2.0);
    res.shieldBig = g.player.earthShieldMax;
    g.player.setEarthShield(0.2);
    res.shieldSmall = g.player.earthShieldMax;
    g.stats.maxHp = oldHp;
    // 2) 合成太虚交翦
    g.stats.equippedTreasures = [null, null, null, null, null];
    g.stats.treasures = [];
    const mk = (id, name, grade, effect) => ({ id, name, grade, element: 'none', desc: '', effect });
    g.stats.treasures.push(mk('e10', '风雷拳套', 'earth', { basicAttackSpeedMul: 1.25, spellSpeedMul: 1.09 }));
    g.stats.treasures.push(mk('e10', '风雷拳套', 'earth', { basicAttackSpeedMul: 1.25, spellSpeedMul: 1.09 }));
    g.stats.treasures.push(mk('e8', '召雷符', 'earth', { special: 'thunder_tribulation', specialValue: 700, specialCooldown: 10 }));
    g.checkAutoSynthesis(); g.applyTreasurePassiveStats();
    res.afterSynth = [...g.stats.equippedTreasures.filter(Boolean), ...g.stats.treasures].map(t => t.id + ':' + t.name);
    res.boltExecute = g.player.boltExecute;
    res.atkSpeedMul = g.player.treasureBasicAttackSpeedMul;
    // 3) 非 BOSS 斩杀
    g.spawnEnemy();
    const list = g.enemies.getChildren();
    const e = list[list.length - 1];
    res.enemyBefore = { hp: e.hp, dead: e.isDead, cls: e.damageTargetClass };
    const r1 = g.applyBoltExecuteExtra(e);
    res.enemyAfter = { dead: e.isDead, hp: e.hp, returned: r1 };
    // 4) BOSS 5% 分支（桩对象）
    const calls = [];
    const stub = { isDead: false, damageTargetClass: 'boss', maxHp: 2000, lastHitDamage: 0,
      takeDamage(amount, skip, opts) { calls.push([amount, JSON.stringify(opts)]); this.lastHitDamage = amount; return false; } };
    const r2 = g.applyBoltExecuteExtra(stub);
    res.bossStub = { calls, r2 };
    // 5) 神使同属性吸收不回血：桩化同属性判定走真 Envoy 太麻烦，直接确认源码编译后行为参数
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
