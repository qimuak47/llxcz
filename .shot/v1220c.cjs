const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => window.PhaserGame.scene.getScene('Game').player, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    if (g.giftOverlay) { g.giftOverlay.destroy(true); g.giftOverlay = undefined; }
    g.paused = false;
    const ui = window.PhaserGame.scene.getScene('UI') || window.PhaserGame.scene.getScene('UIScene');
    const mk = (id, name, grade) => ({ id, name, grade, element:'none', desc:'', effect:{} });
    g.stats.treasures.push(mk('h10','雷鸣指环','human'), mk('e10','风雷拳套','earth'));
    g.stats.equippedTreasures = [null,null,null,null,null];
    g.stats.equippedTreasures[0] = { id:'h10', name:'雷鸣指环', grade:'human', element:'none', desc:'普攻攻速 +12%；2 枚可与 1 个疾风环合成「风雷拳套」', effect:{ basicAttackSpeedMul:1.12 } };
    g.stats.equippedTreasures[1] = { id:'e10', name:'风雷拳套', grade:'earth', element:'none', desc:'普攻攻速 +25%，所有法术频率 +9%；由 1 个疾风环 + 2 枚雷鸣指环合成', effect:{ basicAttackSpeedMul:1.25, spellSpeedMul:1.09 } };
    g.applyTreasurePassiveStats();
    window.__ui = ui;
    if (ui) { ui.paused = false; ui.showTreasurePanel(); }
  });
  await page.waitForTimeout(700);
  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-treasure-panel.png' });

  // 图鉴法宝页：找两件新法宝的图标
  await page.evaluate(() => {
    const ui = window.__ui;
    if (ui) ui.closeTreasurePanel && ui.closeTreasurePanel();
  });
  await b.close();
})();
