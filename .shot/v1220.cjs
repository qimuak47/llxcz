// v1.2.20 校验：图鉴文案（新法宝/配方）+ 自动合成 + 背水一战口径
const { chromium } = require('playwright');

(async () => {
  const browser = await chromium.launch({
    args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });

  // ---- 图鉴文案 ----
  const codex = await page.evaluate(() => {
    window.PhaserGame.scene.start('Codex');
    const s = window.PhaserGame.scene.getScene('Codex');
    const pick = (n) => {
      const e = (s.entries || []).find(x => x.name === n);
      return e ? e.details : null;
    };
    return {
      雷鸣指环: pick('雷鸣指环'),
      风雷拳套: pick('风雷拳套'),
      万灵宝匣: pick('万灵宝匣'),
      造化玉碟: pick('造化玉碟'),
    };
  });
  console.log('=== 图鉴 ===');
  console.log(JSON.stringify(codex, null, 1));

  // ---- 局内：自动合成 + 背水一战 ----
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => window.PhaserGame.scene.getScene('Game').player, null, { timeout: 30000 });
  await page.waitForTimeout(600);

  const before = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    if (g.giftOverlay) { g.giftOverlay.destroy(true); g.giftOverlay = undefined; }
    g.paused = false;
    // 清空装备栏，只留空位
    g.stats.equippedTreasures = [null, null, null, null, null];
    g.stats.treasures = [];
    return { stats: !!g.stats, maxHp: g.stats.maxHp };
  });

  // 塞材料：1 疾风环 + 2 雷鸣指环 → 风雷拳套
  const step1 = await page.evaluate(async () => {
    const g = window.PhaserGame.scene.getScene('Game');
    const mk = (id, name, grade) => ({ id, name, grade, element: 'none', desc: '', effect: {} });
    g.stats.treasures.push(mk('h7', '疾风环', 'human'), mk('h10', '雷鸣指环', 'human'), mk('h10', '雷鸣指环', 'human'));
    g.checkAutoSynthesis();
    const names = [...g.stats.equippedTreasures.filter(Boolean).map(t => t.name), ...g.stats.treasures.map(t => t.name)];
    const gauntlet = [...g.stats.equippedTreasures.filter(Boolean), ...g.stats.treasures].find(t => t.id === 'e10');
    return { names, gauntletEffect: gauntlet ? gauntlet.effect : null };
  });
  console.log('=== 风雷拳套合成 ===');
  console.log(JSON.stringify(step1));

  // 再造 2 个万灵宝匣 + 已有拳套 → 造化玉碟
  const step2 = await page.evaluate(async () => {
    const g = window.PhaserGame.scene.getScene('Game');
    const mk = (id, name, grade) => ({ id, name, grade, element: 'none', desc: '', effect: {} });
    g.stats.treasures.push(mk('e6', '万灵宝匣', 'earth'), mk('e6', '万灵宝匣', 'earth'));
    g.checkAutoSynthesis();
    const all = [...g.stats.equippedTreasures.filter(Boolean), ...g.stats.treasures];
    const jade = all.find(t => t.id === 't6');
    return {
      names: all.map(t => t.name),
      jadeEffect: jade ? jade.effect : null,
      applied: { basicSpeedMul: g.player.treasureBasicAttackSpeedMul },
    };
  });
  console.log('=== 造化玉碟合成 ===');
  console.log(JSON.stringify(step2));

  // ---- 背水一战 ----
  const desperate = await page.evaluate(async () => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.stats.desperateDamageAdd = 80;        // 模拟 4 层
    const maxHp = g.stats.maxHp;
    g.player.hp = maxHp;                    // 满血：不生效
    await new Promise(r => setTimeout(r, 120));
    const full = g.stats.desperateDamage;
    g.player.hp = Math.floor(maxHp * 0.45); // 残血：生效
    await new Promise(r => setTimeout(r, 120));
    const low = g.stats.desperateDamage;
    // 面板与公式同源校验：取一个伤害类法术
    const spell = g.stats.spells.find(s => (s.damageKind ?? 'damage') === 'damage');
    return { full, low, maxHp, spellId: spell && spell.id };
  });
  console.log('=== 背水一战 ===');
  console.log(JSON.stringify(desperate));

  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-panel.png' });
  await browser.close();
})();