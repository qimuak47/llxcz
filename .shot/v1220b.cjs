const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => window.PhaserGame.scene.getScene('Game').player, null, { timeout: 30000 });
  await page.waitForTimeout(500);
  const r = await page.evaluate(async () => {
    const g = window.PhaserGame.scene.getScene('Game');
    if (g.giftOverlay) { g.giftOverlay.destroy(true); g.giftOverlay = undefined; }
    g.paused = false;
    g.stats.equippedTreasures = [null,null,null,null,null];
    const jade = (await 0, null);
    // 从已有池里造一件 t6：用合成产物结构手搓同款 effect
    g.stats.equippedTreasures[0] = { id:'t6', name:'造化玉碟', grade:'heaven', element:'none', desc:'', effect:{ spellDamageMul:1.44, spellRangeMul:1.15, spellSpeedMul:1.22, basicAttackDamageMul:1.5, basicAttackSpeedMul:1.35 } };
    g.applyTreasurePassiveStats();
    await new Promise(r2 => setTimeout(r2, 200));
    g.applyTreasurePassiveStats();
    return { basicSpeedMul: g.player.treasureBasicAttackSpeedMul, basicDmgMul: g.player.treasureBasicAttackDamageMul };
  });
  console.log(JSON.stringify(r));
  await b.close();
})();
