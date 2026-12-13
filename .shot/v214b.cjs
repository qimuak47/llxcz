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
    const res = {};

    // 把漩涡从场景组里摘掉，改由脚本手动喂帧，排除敌人走位的影响
    const makeVortex = (dps, atX, atY) => {
      s.events.emit('spawn-fire-vortex', atX, atY, 140, 60, dps, false, 'shop_fire', '火焰漩涡');
      const v = s.fireVortices.getChildren()[s.fireVortices.getChildren().length - 1];
      s.fireVortices.remove(v);
      return v;
    };

    // ---- 1. 节拍与总量（假目标，无防御）----
    const fake = {
      x: s.player.x, y: s.player.y, active: true, isDead: false, hits: [],
      takeDamage(d) { this.hits.push(+d.toFixed(2)); },
      applyKnockback() {}, setAttackElement() {},
    };
    const v1 = makeVortex(1000, s.player.x, s.player.y);
    for (let i = 0; i < 60; i++) v1.applyEffect([fake], 1 / 60);
    res.cadence = { ticksPerSecond: fake.hits.length, tickDamage: fake.hits,
      totalPerSecond: +fake.hits.reduce((a, b) => a + b, 0).toFixed(1) };

    // ---- 2. 高防 + 末法魔化（复刻用户日志的靶子）----
    const list = s.enemies.getChildren().filter(x => x.active && !x.isDead);
    res.enemyCount = s.enemies.getChildren().length;
    if (list.length) {
      const e = list[0];
      const setDef = (obj, v) => { if (typeof obj.defense === 'number') { obj.defense = v; } else { obj.defense.defense = v; obj.defense.tempDefense = 0; obj.defense.extraDefense = 0; } };
      setDef(e, 26);
      e.magicDesolation = true; e.element = 'none';
      e.maxHp = e.hp = 900000;
      let net = 0, calls = 0;
      const orig = e.takeDamage.bind(e);
      e.takeDamage = function (a, ...rest) { calls++; const b = e.hp; const r = orig(a, ...rest); net += b - e.hp; return r; };
      const v2 = makeVortex(2946, e.x, e.y);
      for (let i = 0; i < 60; i++) v2.applyEffect([e], 1 / 60);
      res.armoredTarget = { callsPerSecond: calls, netPerSecond: +net.toFixed(1),
        note: '旧版逐帧: (2946*0.08-26)*60≈0；新版: 2×1473×0.08 - 2×26' };
      e.takeDamage = orig;
    }

    // ---- 3. 中毒穿防（API 级）----
    if (list.length) {
      const e = list[0];
      if (typeof e.defense === 'number') { e.defense = 20; } else { e.defense.defense = 20; e.defense.tempDefense = 0; e.defense.extraDefense = 0; }
      e.magicDesolation = false;
      e.maxHp = 900000; e.hp = 900000;
      const b1 = e.hp; e.takeDamage(100, true, false, {});
      const withDef = +(b1 - e.hp).toFixed(2);
      const b2 = e.hp; e.takeDamage(100, true, false, { ignoreDefense: true });
      const ignoreDef = +(b2 - e.hp).toFixed(2);
      res.poisonDefenseCheck = { hp: e.hp, def: e.defense, normalHit: withDef, ignoreDefenseHit: ignoreDef };
    }
    return res;
  });
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})();
