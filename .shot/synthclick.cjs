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
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const mk = (id, name, grade, desc, effect) => ({ id, name, grade, element: 'none', desc, effect });
    g.stats.equippedTreasures = [mk('e10','风雷拳套','earth','普攻攻速 +25%，所有法术频率 +9%',{basicAttackSpeedMul:1.25,spellSpeedMul:1.09}), null, null, null, null];
    g.stats.treasures = [
      mk('e10','风雷拳套','earth','普攻攻速 +25%，所有法术频率 +9%',{basicAttackSpeedMul:1.25,spellSpeedMul:1.09}),
      mk('e8','召雷符','earth','稀有：每10秒秒杀700范围内小怪',{}),
    ];
    window.PhaserGame.scene.getScene('UI').showTreasurePanel();
  });
  await page.waitForTimeout(400);
  await page.mouse.click(652, 400 - 205 + 78 + 9); // 自动合成开关（估算）
  await page.waitForTimeout(400);
  console.log('auto after toggle', await page.evaluate(() => JSON.parse(localStorage.getItem('lao_lei_save_v1')).autoSynthesis));
  // 点击装备栏第一格（风雷拳套）
  await page.mouse.click(488, 331);
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/home/user/llxcz/.shot/click-synpage.png' });
  const frameOpen = await page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    return { syn: !!ui.synthesisFrame, sel: ui.synthesisSelectedId };
  });
  console.log('opened', JSON.stringify(frameOpen));
  await page.mouse.click(873, 407); // 太虚交翦 合成按钮
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/home/user/llxcz/.shot/click-synthdone.png' });
  const after = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const all = [...g.stats.equippedTreasures.filter(Boolean), ...g.stats.treasures];
    return { ids: all.map(t => t.id + ':' + t.name), sel: window.PhaserGame.scene.getScene('UI').synthesisSelectedId, bolt: g.player.boltExecute };
  });
  console.log('after', JSON.stringify(after));
  await b.close();
})();
