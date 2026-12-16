// v1.2.17 五行链路修复探针：厚土壁垒落地瞬伤、回旋炎波土行余波
const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 720 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e.message).slice(0, 200)));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    return s && s.player && s.stats;
  }, null, { timeout: 15000 });

  const out = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }
    s.paused = false;
    const p = s.player;
    const res = {};

    // 造 4 只神使出来，验证落地瞬伤现在打得到它们
    for (let i = 0; i < 4; i++) s.spawnEnvoy();
    const pick = (g) => g.getChildren().filter(e => e.active && !e.isDead);
    const pool = [...pick(s.envoys)];
    const list = [];
    pool.slice(0, 8).forEach((e, i) => {
      const a = (i / 8) * Math.PI * 2;
      e.x = p.x + Math.cos(a) * 25;
      e.y = p.y + Math.sin(a) * 25;
      e.maxHp = 200000; e.hp = 200000;
      // 强制四种五行各一只，看土行倍率是否落地（土克水 ×2 / 木克土 ×0.5）
      e.element = ['water', 'wood', 'metal', 'earth'][i % 4];
      e.setVelocity?.(0, 0);
      list.push(e);
    });

    // ===== 1. 厚土壁垒落地瞬伤（radius=0 → 8 面墙全叠在玩家身上）=====
    const before = list.map(e => e.hp);
    s.spellEffects.applySpellEffect({
      kind: 'wall', x: p.x, y: p.y, radius: 0,
      duration: 3, charges: 3, damage: 300, element: 'earth',
      spellId: 'spell_earth', spellName: '厚土壁垒',
    });
    res.wallLanding = list.map((e, i) => ({
      cls: e.constructor.name, el: e.element, def: Math.round(e.defense ?? 0),
      dealt: Math.round(before[i] - e.hp),
    }));

    // ===== 2. 回旋炎波土行余波（土打水 ×2 / 土打木 ×0.5）=====
    // 伤害 1000 → 余波基数 500，再按土行相克
    const afterWall = list.map(e => e.hp);
    s.spellEffects.bounceEarthBurst({ x: p.x, y: p.y, sourceKey: null, sourceLabel: null }, 1000);
    res.earthBurst = list.map((e, i) => ({
      el: e.element, dealt: Math.round(afterWall[i] - e.hp),
    }));
    res.left = list.map(e => ({ cls: e.constructor.name, el: e.element, hp: Math.round(e.hp) }));
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  console.log('ERRORS', errors);
  await b.close();
})();