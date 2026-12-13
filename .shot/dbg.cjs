const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(3000);
  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const e = s.enemies.getChildren().filter(x => x.active && !x.isDead)[0];
    if (!e) return { noEnemy: true };
    const r = { cls: e.constructor.name, hp0: e.hp, maxHp0: e.maxHp, def: e.defense, defense: e.defense };
    e.defense = 26;
    e.maxHp = 900000; e.hp = 900000;
    r.afterSet = { hp: e.hp, maxHp: e.maxHp };
    const before = e.hp;
    e.takeDamage(100, true, false, {});
    r.plain = { lost: before - e.hp, hp: e.hp };
    const b2 = e.hp;
    e.takeDamage(100, true, false, { ignoreDefense: true });
    r.ignoreDef = { lost: b2 - e.hp, hp: e.hp };
    // 再看一次漩涡
    s.events.emit('spawn-fire-vortex', e.x, e.y, 140, 60, 2946, false, 'shop_fire', '火焰漩涡');
    const v = s.fireVortices.getChildren()[s.fireVortices.getChildren().length - 1];
    s.fireVortices.remove(v);
    r.vortexDamage = v.damage;
    const b3 = e.hp;
    v.applyEffect([e], 1/60);
    r.oneFrame = { lost: b3 - e.hp, hp: e.hp, dotAcc: v.dotAcc };
    return r;
  });
  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})();
