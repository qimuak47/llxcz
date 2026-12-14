const { chromium } = require('playwright');
(async () => {
  const size = process.env.VP === 'portrait' ? { width: 420, height: 800 } : { width: 1280, height: 720 };
  const browser = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await browser.newPage({ viewport: size });
  page.on('pageerror', e => console.log('PAGEERROR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html', { waitUntil: 'load' });
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s && s.player && s.stats; }, null, { timeout: 60000 });
  await page.waitForTimeout(2500);
  const info = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    s.paused = false; s.coin = 20; s.shopCost = 12;
    s.shopSystem.openShop({ x: s.player.x + 200, y: s.player.y, used: false, destroy(){ this.used = true; } });
    return { coin: s.coin, cost: s.shopCost, overlay: !!s.upgradeOverlay, paused: s.paused, cd: s.shopTipCooldown };
  });
  console.log(info);
  await page.waitForTimeout(900);
  await page.screenshot({ path: '/tmp/shop-open.png' });
  await page.evaluate(() => { window.PhaserGame.scene.getScene('Game').coin = 3; });
  // 点击第一张卡（钱不够）
  const clicked = await page.evaluate(() => {
    const s = window.PhaserGame.scene.getScene('Game');
    const root = s.upgradeOverlay;
    if (!root) return 'no-overlay';
    // 找深度最靠后的 card container：直接扫 upgradeOverlay 里的子容器
    let n = 0;
    for (const c of root.list) {
      if (c.type === 'Container' && c.input && c.input.enabled) { c.emit('pointerdown'); n++; }
    }
    return `emitted ${n}`;
  });
  console.log(clicked);
  await page.waitForTimeout(400);
  await page.screenshot({ path: `/tmp/shop-tip-${process.env.VP || 'land'}.png` });
  await browser.close();
})();
