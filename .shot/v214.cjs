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

  const r1 = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    // ---- 1. 节拍与总量（纯逻辑，用假目标）----
    const fake = {
      x: 0, y: 0, active: true, isDead: false,
      hits: [],
      takeDamage(d) { this.hits.push(+d.toFixed(2)); },
      applyKnockback() {},
      setAttackElement() {},
    };
    const cx = s.player.x, cy = s.player.y;
    s.fireVortices.clear(true, true);
    s.events.emit('spawn-fire-vortex', cx, cy, 120, 30, 1000, false, 'shop_fire', '火焰漩涡');
    const v = s.fireVortices.getChildren()[0];
    fake.x = cx; fake.y = cy;
    // 模拟 60 帧 @60fps，每帧都喂同一个目标
    for (let i = 0; i < 60; i++) v.applyEffect([fake], 1 / 60);
    const total = fake.hits.reduce((a, b) => a + b, 0);
    return { ticksPerSecond: fake.hits.length, tickDamage: fake.hits, total: +total.toFixed(1), dpsParam: 1000 };
  });

  const r2 = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const list = s.enemies.getChildren();
    if (!list.length) return { skip: 'no enemy' };
    const e = list[0];
    // 造一个「高防 + 末法魔化」的靶子，跟用户日志里的神使同口径
    e.defense = 26; e.tempDefense = 0; e.extraDefense = 0;
    e.magicDesolation = true;
    e.element = 'none';
    e.maxHp = e.hp = 900000; // 别被一次打死，也别触发大量回血
    let calls = 0;
    const orig = e.takeDamage.bind(e);
    e.takeDamage = function (amount, ...rest) { calls++; return orig(amount, ...rest); };
    s.fireVortices.clear(true, true);
    s.events.emit('spawn-fire-vortex', e.x, e.y, 140, 30, 2946, false, 'shop_fire', '火焰漩涡');
    return { hp0: e.hp, x: e.x, y: e.y, def: e.defense };
  });

  if (!r2.skip) {
    await page.waitForTimeout(2050);
    Object.assign(r2, await page.evaluate(() => {
      const s = window.PhaserGame.scene.getScene('Game');
      const e = s.enemies.getChildren()[0];
      return { hpAfter: e === undefined ? null : e.hp, calls: e === undefined ? null : undefined };
    }));
  }

  // ---- 3. 中毒穿防 ----
  const r3 = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const list = s.enemies.getChildren();
    if (!list.length) return { skip: 'no enemy' };
    const e = list[0];
    e.defense = 20; e.tempDefense = 0; e.extraDefense = 0;
    e.magicDesolation = false;
    e.maxHp = e.hp = 900000;
    e.applyPoison(100, 3);
    return { hp0: e.hp, def: 20 };
  });
  await page.waitForTimeout(1050);
  const r3b = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const e = s.enemies.getChildren()[0];
    return e ? { hpAfter: e.hp } : { gone: true };
  });

  console.log(JSON.stringify({ vortexLogic: r1, vortexRealTarget: r2, poison: { ...r3, ...r3b,
    lost: r3.hp0 !== undefined && r3b.hpAfter !== undefined ? +(r3.hp0 - r3b.hpAfter).toFixed(1) : null } }, null, 2));
  await browser.close();
})();
