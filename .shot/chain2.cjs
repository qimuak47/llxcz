const { chromium } = require('playwright');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=swiftshader','--enable-unsafe-swiftshader','--no-sandbox'] });
  const page = await b.newPage({ viewport: { width: 1280, height: 800 } });
  page.on('pageerror', e => console.log('PAGEERR', e.message));
  await page.goto('file:///home/user/llxcz/dist/index.html');
  await page.waitForFunction(() => !!window.PhaserGame, null, { timeout: 30000 });
  await page.evaluate(() => window.PhaserGame.scene.start('Game'));
  await page.waitForTimeout(2200);
  await page.mouse.click(400, 418);
  await page.waitForTimeout(800);

  const out = await page.evaluate(async () => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.paused = false;
    const res = {};

    const setup = (n) => {
      g.enemies.clear(true, true);
      g.projectiles.clear(true, true);
      for (let i = 0; i < n; i++) g.spawnEnemy();
      const list = g.enemies.getChildren();
      const px = g.player.x, py = g.player.y;
      list.forEach((e, i) => {
        e.setPosition(px + 200 + i * 80, py);
        e.moveSpeed = 0;
        e.hp = 1e7; e.maxHp = 1e7;
        if (e.defense) e.defense.defense = 0;
      });
      return list;
    };

    const trial = async (boltCount) => {
      const list = setup(4);
      const fx = [], dmg = [];
      const onFx = (x1, y1, x2, y2) => fx.push([Math.round(x1), Math.round(y1), Math.round(x2), Math.round(y2)]);
      const onDmg = (t, d) => dmg.push(Math.round(d));
      g.events.on('chain-fx', onFx);
      g.events.on('chain-damage', onDmg);

      // 真实发射：每颗雷弹走 player-fire，各自带 chain 标记
      for (let i = 0; i < boltCount; i++) {
        g.events.emit('player-fire', g.player.x, g.player.y, 420, 0, 30, 0, true, 18, false);
      }
      const bolts = g.projectiles.getChildren().slice();
      // 每颗雷弹各自命中一个不同敌人（模拟磁暴分流的两发打不同目标）
      bolts.forEach((p, i) => p.onHit(list[i], g.enemies.getChildren()));
      await new Promise(r => setTimeout(r, 120));
      g.events.off('chain-fx', onFx);
      g.events.off('chain-damage', onDmg);
      return { bolts: bolts.length, chainHops: fx.length, chainDmgCount: dmg.length, dmg, fx };
    };

    res.single = await trial(1);
    res.double = await trial(2);
    return res;
  });
  console.log(JSON.stringify(out, null, 1));
  await b.close();
})();
