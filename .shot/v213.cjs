const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', (e) => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html?envoylog=1', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => {
    const g = window.PhaserGame;
    const s = g && g.scene.getScene('Game');
    return s && s.player && s.stats;
  }, null, { timeout: 60000 });
  await page.waitForTimeout(2500);

  const out = await page.evaluate(() => {
    const g = window.PhaserGame;
    const s = g.scene.getScene('Game');
    const r = {};

    // ---------- A. 好甜塔：换装不再立刻给满盾 ----------
    const m3 = {
      id: 'm3', name: '好甜塔', grade: 'mortal', element: 'none',
      desc: '', effect: { voidShield: 150 },
    };
    s.player.voidShield = 0;
    s.player.setVoidShieldMax(0);
    s.voidShieldRefreshTimer = 99;
    s.stats.equippedTreasures.push(m3);
    s.applyTreasurePassiveStats();
    r.equipFirst = { cap: s.player.voidShieldCap, shield: s.player.voidShield, timer: +s.voidShieldRefreshTimer.toFixed(2) };

    // 盾满了以后，脱下来再装回去 → 不该重新满盾
    s.player.refreshVoidShield();
    r.beforeSwap = s.player.voidShield;
    s.stats.equippedTreasures.pop();
    s.applyTreasurePassiveStats();
    r.afterUnequip = { cap: s.player.voidShieldCap, shield: s.player.voidShield };
    s.voidShieldRefreshTimer = 5; // 假装计时器已经走了一段
    s.stats.equippedTreasures.push(m3);
    s.applyTreasurePassiveStats();
    r.afterReequip = { cap: s.player.voidShieldCap, shield: s.player.voidShield, timer: +s.voidShieldRefreshTimer.toFixed(2) };

    // ---------- B. 火焰漩涡进化：漩涡内暴击 +30% ----------
    const cx = s.player.x + 60, cy = s.player.y;
    s.events.emit('spawn-fire-vortex', cx, cy, 80, 30, 0, true, 'shop_fire', '火焰漩涡');
    s.events.emit('spawn-fire-vortex', cx, cy, 80, 30, 0, true, 'shop_fire', '火焰漩涡');
    r.critInsideTwoEvolved = s.critChanceBonusAt(cx, cy);
    r.critOutside = s.critChanceBonusAt(cx + 400, cy);
    // 清掉进化漩涡，只留未进化的
    for (const v of s.fireVortices.getChildren().slice()) v.destroy();
    s.events.emit('spawn-fire-vortex', cx, cy, 80, 30, 0, false, 'shop_fire', '火焰漩涡');
    r.critInsidePlainOnly = s.critChanceBonusAt(cx, cy);
    r.vortexCountAfter = s.fireVortices.getChildren().length;
    for (const v of s.fireVortices.getChildren().slice()) v.destroy();

    // ---------- C. 庚金剑气：中毒时长随等级 +1 秒 ----------
    const def = {
      id: 'metal', element: 'metal', name: '庚金剑气',
      trigger: 'auto', interval: 3, type: 'projectile',
      damageMul: 2.2, poisonRatio: 0.03, duration: 2, durationPerStack: 1,
    };
    const durations = {};
    for (const lv of [1, 2, 4]) {
      s.stats.spellStacks.metal = lv;
      s.spellProjectiles.clear(true, true);
      s.player.castSpell(def, { source: 'auto' });
      const list = s.spellProjectiles.getChildren();
      durations['lv' + lv] = list.map((p) => p.poisonDuration);
    }
    r.poisonDuration = durations;
    return r;
  });

  console.log(JSON.stringify(out, null, 2));
  await browser.close();
})();
