const { chromium } = require('playwright');
const W = +process.argv[2] || 1280, H = +process.argv[3] || 800;
const tag = process.argv[4] || 'd';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2400);
  await page.mouse.click(W === 1280 ? 640 : 200, W === 1280 ? 418 : 470);
  await page.waitForTimeout(3600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const mk = (id, name, grade, desc, effect) => ({ id, name, grade, element: 'none', desc, effect });
    g.stats.equippedTreasures = [mk('e10','风雷拳套','earth','普攻攻速 +25%，所有法术频率 +9%；由 1 个疾风环 + 2 枚雷鸣指环合成',{basicAttackSpeedMul:1.25,spellSpeedMul:1.09}), null, null, null, null];
    g.stats.treasures = [
      mk('e10','风雷拳套','earth','普攻攻速 +25%，所有法术频率 +9%；由 1 个疾风环 + 2 枚雷鸣指环合成',{basicAttackSpeedMul:1.25,spellSpeedMul:1.09}),
      mk('e8','召雷符','earth','稀有：每10秒秒杀700范围内小怪',{}),
      mk('e1','灵山竹杖','earth','木行法术伤害 +15%',{}),
      mk('m1','猪鲜剑','mortal','基础伤害 +10；每次击杀有 0.6% 几率碎裂',{}),
    ];
    window.PhaserGame.scene.getScene('UI').showTreasurePanel();
  });
  await page.waitForTimeout(400);
  // 通过内部直接关掉自动合成（避免坐标因面板高度变化）
  await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    const stats = window.PhaserGame.scene.getScene('Game').stats;
    // 走 UI 开关点击更真实：使用 treasureSlots 中 toggle 的 hit。直接模拟重绘切换：
    localStorage.setItem('lao_lei_save_v1', JSON.stringify({ ...JSON.parse(localStorage.getItem('lao_lei_save_v1') || '{}'), autoSynthesis: false }));
  });
  await page.reload();
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2400);
  await page.mouse.click(W === 1280 ? 640 : 200, W === 1280 ? 418 : 470);
  await page.waitForTimeout(3600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const mk = (id, name, grade, desc, effect) => ({ id, name, grade, element: 'none', desc, effect });
    g.stats.equippedTreasures = [mk('e10','风雷拳套','earth','普攻攻速 +25%，所有法术频率 +9%；由 1 个疾风环 + 2 枚雷鸣指环合成',{basicAttackSpeedMul:1.25,spellSpeedMul:1.09}), null, null, null, null];
    g.stats.treasures = [
      mk('e10','风雷拳套','earth','普攻攻速 +25%，所有法术频率 +9%；由 1 个疾风环 + 2 枚雷鸣指环合成',{basicAttackSpeedMul:1.25,spellSpeedMul:1.09}),
      mk('e8','召雷符','earth','稀有：每10秒秒杀700范围内小怪',{}),
      mk('e1','灵山竹杖','earth','木行法术伤害 +15%',{}),
      mk('m1','猪鲜剑','mortal','基础伤害 +10；每次击杀有 0.6% 几率碎裂',{}),
    ];
    window.PhaserGame.scene.getScene('UI').showTreasurePanel();
  });
  await page.waitForTimeout(500);
  // 点装备栏第一格（选中）
  const geo = await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    const f = ui.treasureFrame;
    const areaW = f.width - 44;
    // 重算格子 size：与 render 同逻辑
    const gap = 8; const bagLen = 4; const top = -f.halfH + 78;
    const bottomLimit = f.halfH - 30 - ui.treasureDetailH;
    let size = 68, cols = 1, rows = 1;
    for (; size >= 40; size -= 4) {
      cols = Math.max(1, Math.floor((areaW + gap) / (size + gap)));
      const gridTop = top + 24 + size + 16 + 24;
      rows = Math.floor((bottomLimit - gridTop + gap) / (size + gap));
      if (rows >= 1 && size * 5 + gap * 4 <= areaW && cols * rows >= bagLen) break;
    }
    const equipTotalW = 5 * size + 4 * gap;
    const equipX = -equipTotalW / 2 + size / 2;
    return {
      cx: innerWidth / 2, cy: innerHeight / 2,
      equip0: { x: innerWidth / 2 + equipX, y: innerHeight / 2 + top + 24 + size / 2 },
      blockH: ui.treasureDetailH,
      hh: f.halfH,
      blockW: f.width - 44,
    };
  });
  await page.mouse.click(geo.equip0.x, geo.equip0.y);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-btn-2col.png` });
  // 点击“合成”按钮（熔铸左边）
  const bx = geo.cx + geo.blockW / 2 - 10 - 72 - 6 - 36;
  const by = geo.cy + geo.hh - 30 - geo.blockH / 2 + 4;
  await page.mouse.click(bx, by);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-syn-noMortal.png` });
  const state = await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    return { syn: !!ui.synthesisFrame, sel: ui.synthesisSelectedId };
  });
  console.log(tag, JSON.stringify(state));
  await b.close();
})();
