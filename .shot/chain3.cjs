const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2300);
  await page.mouse.click(640, 418);
  await page.waitForTimeout(3600);
  const out = await page.evaluate(async () => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.paused = false;
    g.enemies.clear(true, true);
    g.projectiles.clear(true, true);
    for (let i = 0; i < 5; i++) g.spawnEnemy();
    const list = g.enemies.getChildren();
    const px = g.player.x, py = g.player.y;
    list.forEach((e, i) => { e.setPosition(px + 200 + i * 55, py); e.moveSpeed = 0; e.hp = 1e7; e.maxHp = 1e7; if (e.defense) e.defense.defense = 0; });
    const fx = [];
    const onFx = (a, bb, c, d) => fx.push(1);
    g.events.on('chain-fx', onFx);
    // 一颗穿透 1 的雷弹，连续命中两个敌人
    g.events.emit('player-fire', g.player.x, g.player.y, 420, 0, 30, 1, true, 18, false);
    const p = g.projectiles.getChildren()[0];
    p.onHit(list[0], list);
    p.onHit(list[1], list);
    await new Promise(r => setTimeout(r, 150));
    g.events.off('chain-fx', onFx);
    return { pierceHits: 2, chainHops: fx.length };
  });
  console.log(JSON.stringify(out));
  await b.close();
})();
