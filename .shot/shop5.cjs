const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2200);
  const info = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    s.paused = false; s.coin = 20; s.shopCost = 12;
    s.shopSystem.openShop({ x: s.player.x, y: s.player.y, used: false, destroy(){} });
    const root = s.upgradeOverlay;
    const tip = root.list[root.list.length - 1];
    // 单独加一个红方块进 root，验证 root 的渲染
    const probe = s.add.rectangle(1440, 700, 120, 24, 0xff0000, 1).setDepth(999);
    root.add(probe);
    tip.setVisible(true).setAlpha(1);
    const gg = s.add.graphics();
    gg.fillStyle(0xffff00, 1); gg.fillRect(-40, 30, 80, 16);
    tip.add(gg);
    return { tipIdx: root.list.indexOf(tip), tipDepth: tip.depth, flags: tip.list.map(k => ({ t: k.type, rf: k.renderFlags, dl: !!k.displayList, pc: !!k.parentContainer, a: k.alpha, v: k.visible, sc: k.scaleX })) };
  });
  console.log(JSON.stringify(info));
  await page.waitForTimeout(300);
  await page.screenshot({ path: '/tmp/shop5.png' });
  await browser.close();
})();
