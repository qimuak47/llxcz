const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2000);
  await page.mouse.click(400, 418);            // 选第一张天意馈赠
  await page.waitForTimeout(800);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const ui = window.PhaserGame.scene.getScene('UI');
    g.paused = false; ui.paused = false;
    g.stats.equippedTreasures = [null,null,null,null,null];
    g.stats.equippedTreasures[0] = { id:'h10', name:'雷鸣指环', grade:'human', element:'none', desc:'普攻攻速 +12%；2 枚可与 1 个疾风环合成「风雷拳套」', effect:{ basicAttackSpeedMul:1.12 } };
    g.stats.equippedTreasures[1] = { id:'e10', name:'风雷拳套', grade:'earth', element:'none', desc:'普攻攻速 +25%，所有法术频率 +9%；由 1 个疾风环 + 2 枚雷鸣指环合成', effect:{ basicAttackSpeedMul:1.25, spellSpeedMul:1.09 } };
    g.stats.equippedTreasures[2] = { id:'t6', name:'造化玉碟', grade:'heaven', element:'none', desc:'所有法术伤害 +44%，范围 +15%，频率 +22%，普攻伤害 +50%，普攻攻速 +35%；由 2 个万灵宝匣 + 1 个风雷拳套合成', effect:{ spellDamageMul:1.44, spellRangeMul:1.15, spellSpeedMul:1.22, basicAttackDamageMul:1.5, basicAttackSpeedMul:1.35 } };
    g.stats.treasures = [];
    g.applyTreasurePassiveStats();
    ui.showTreasurePanel();
  });
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-bag.png' });
  const info = await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    return { basicSpeed: g.player.treasureBasicAttackSpeedMul, damage: g.stats.damage, desperate: g.stats.desperateDamageAdd };
  });
  console.log(JSON.stringify(info));
  await b.close();
})();
