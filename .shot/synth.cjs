const { chromium } = require('playwright');
const W = +process.argv[2] || 1280, H = +process.argv[3] || 800;
const tag = process.argv[4] || 'd';
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: W, height: H } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  page.on('console', m => { if (m.type() === 'error') console.log('CONSOLE', m.text()); });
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
      mk('e8','召雷符','earth','稀有：每10秒秒杀700范围内小怪，对弟子老祖造成40%最大生命伤害',{special:'thunder_tribulation'}),
      mk('e6','万灵宝匣','earth','普攻伤害 +20%；由 2 聚灵佩 + 1 疾风环合成',{}),
      mk('h7','疾风环','human','普攻攻速 +10%',{basicAttackSpeedMul:1.1}),
      mk('h10','雷鸣指环','human','普攻攻速 +12%；2 枚可与 1 个疾风环合成「风雷拳套」',{basicAttackSpeedMul:1.12}),
      mk('h10','雷鸣指环','human','普攻攻速 +12%；2 枚可与 1 个疾风环合成「风雷拳套」',{basicAttackSpeedMul:1.12}),
    ];
    window.PhaserGame.scene.getScene('UI').showTreasurePanel();
  });
  await page.waitForTimeout(600);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-syn-auto-on.png` });
  // 点击“自动合成”开关（面板顶部行）
  const box = await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    const f = ui.treasureFrame;
    return { cx: window.innerWidth / 2, cy: window.innerHeight / 2, hh: f.halfH };
  });
  const tx = box.cx + 12, ty = box.cy + (-box.hh + 78) + 9;
  await page.mouse.click(tx, ty);
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-syn-auto-off.png` });
  console.log('toggle saved:', await page.evaluate(() => JSON.parse(localStorage.getItem('lao_lei_save_v1')).autoSynthesis));
  // 点击一个发光slot（先点背包第一件 e10）— 用 UI 内部坐标算：创建slot对象无法直接取，改用页面点击近似；
  // 这里改为直接调 showSynthesisPanel('e10')（等同于点选）
  await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    ui.treasureFrame.close();
    ui.showSynthesisPanel('e10');
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: `/home/user/llxcz/.shot/${tag}-syn-page.png` });
  await b.close();
})();
