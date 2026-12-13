const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2000);
  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    // 真实的 shop_water 卡片：从场景里拿 UPGRADE_POOL 不可，直接构造同结构
    const card = { id: 'shop_water', name: '定身寒针', desc: '', rarity: 'epic', maxStacks: 8,
      effect: { unlockSpell: {
        id: 'shop_water', element: 'water', name: '定身寒针',
        trigger: 'auto', interval: 1.5, type: 'freeze', damageMul: 2.0, value: 2.5, desc: '',
      } } };
    s.stats.spells = [];
    s.stats.spellStacks = {};
    const r = {};
    for (let lv = 1; lv <= 8; lv++) {
      // 直接调用运行时暴露的 applyUpgrade 不可得，用 levelUp 钩子？改用 stats 手动复制逻辑不可靠
      // 这里通过 selectUpgrade 走真实路径
      s.levelUp.selectUpgrade(card);
      const sp = s.stats.spells.find(x => x.id === 'shop_water');
      s.spellProjectiles.clear(true, true);
      s.player.castSpell(sp, { source: 'auto' });
      const ps = s.spellProjectiles.getChildren();
      r[lv] = { value: +sp.value.toFixed(2), freeze: ps.length ? +ps[0].freezeDuration.toFixed(2) : null, evolved: !!sp.evolved };
    }
    return r;
  });
  console.log(JSON.stringify(out, null, 1));
  await browser.close();
})();
