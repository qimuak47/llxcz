const { chromium } = require('playwright');
(async () => {
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2200);
  await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    s.paused = false; s.coin = 20; s.shopCost = 12;
    s.shopSystem.openShop({ x: s.player.x, y: s.player.y, used: false, destroy(){} });
  });
  await page.waitForTimeout(600);
  await page.evaluate(() => { window.PhaserGame.scene.getScene('Game').coin = 3; });
  await page.mouse.click(400, 360);
  await page.waitForTimeout(200);
  const info = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const cam = s.cameras.main;
    const dump = o => ({
      type: o.type, x: Math.round(o.x), y: Math.round(o.y), a: o.alpha, v: o.visible, active: o.active,
      d: o.depth, bm: o.blendMode, cf: o.cameraFilter, sf: [o.scrollFactorX, o.scrollFactorY],
      rf: o.renderFlags, sc: [o.scaleX, o.scaleY], pc: !!o.parentContainer, willRender: o.willRender ? o.willRender(cam) : null,
    });
    const tip = s.children.list.find(o => o.type === 'Container' && o.list?.some(k => k.type === 'Text' && /不足/.test(k.text)));
    // 往提示容器里塞两个探针：一个方块、一个红字
    s.children.bringToTop(tip); tip.setDepth(2000);
    tip.add(s.add.rectangle(0, 30, 120, 16, 0x00ff00, 1));
    const txt2 = s.add.text(0, -30, '探针字', { fontFamily: 'Microsoft YaHei, sans-serif', fontSize: '18px', color: '#ff0000' }).setOrigin(0.5);
    tip.add(txt2);
    return {
      sameParent: tip.list.map(k => k.parentContainer === tip),
      parentTypes: tip.list.map(k => k.parentContainer?.type),
      tipInScene: s.children.list.includes(tip),
      tipIdx: s.children.list.indexOf(tip),
      lastIdx: s.children.list.length - 1,
      depthOfLast: s.children.list[s.children.list.length - 1].depth,
      sorted: s.children.list.slice(-4).map(o => ({ t: o.type, d: o.depth })),
      tipListOrder: tip.list.map(k => k.type),
    };
  });
  await page.waitForTimeout(100);
  await page.screenshot({ path: '/tmp/shop8.png' });
  console.log(JSON.stringify(info, null, 1));
  await browser.close();
})();
