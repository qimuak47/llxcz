const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame);
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2400);
  await page.mouse.click(640, 418);
  await page.waitForTimeout(3600);
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const mk = (id, name, grade, desc, effect) => ({ id, name, grade, element: 'none', desc, effect });
    g.stats.treasures = [
      mk('e1','灵山竹杖','earth','木行法术伤害 +15%',{}),
      mk('e1','灵山竹杖','earth','木行法术伤害 +15%',{}),
      mk('e1','灵山竹杖','earth','木行法术伤害 +15%',{}),
      mk('t1','月彩花芍氅','heaven','木行天品',{}),
      mk('m1','猪鲜剑','mortal','凡品',{}),
    ];
    window.PhaserGame.scene.getScene('UI').showSynthesisPanel('e1');
  });
  await page.waitForTimeout(500);
  await page.screenshot({ path: '/home/user/llxcz/.shot/d-syn-e1.png' });
  await b.close();
})();
