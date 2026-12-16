const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2000);
  await page.mouse.click(400, 418);
  await page.waitForTimeout(700);
  const read = () => page.evaluate(() => {
    const ui = window.PhaserGame.scene.getScene('UI');
    const out = [];
    const walk = (o) => {
      if (!o) return;
      if (o.type === 'Text' && typeof o.text === 'string') out.push(o.text);
      if (o.list) o.list.forEach(walk);
    };
    walk(ui.children);
    // 取「伤害」芯片附近的数字：直接返回全部文本，由外层挑
    return out;
  });
  // 打开属性面板（HUD 右上按钮之一）。先直接用 UI 面板：属性面板在按下 Tab / 点击头盔按钮
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    const ui = window.PhaserGame.scene.getScene('UI');
    g.paused = false; ui.paused = false;
    g.stats.desperateDamageAdd = 80;
    g.player.hp = g.stats.maxHp;
    ui.toggleStatsPanel ? ui.toggleStatsPanel() : (ui.showStatsPanel && ui.showStatsPanel());
  });
  await page.waitForTimeout(600);
  const full = await read();
  await page.evaluate(() => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.player.hp = Math.floor(g.stats.maxHp * 0.4);
  });
  await page.waitForTimeout(600);
  const low = await read();
  await page.screenshot({ path: '/home/user/llxcz/.shot/v1220-stats.png' });
  const pick = (arr) => arr.filter(t => /^\d+$/.test(t) || /^[\d.]+$/.test(t)).slice(0, 14);
  console.log('full', JSON.stringify(pick(full)));
  console.log('low ', JSON.stringify(pick(low)));
  await b.close();
})();
