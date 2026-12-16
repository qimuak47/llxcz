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

  const run = async (count) => page.evaluate(async (count) => {
    const g = window.PhaserGame.scene.getScene('Game');
    g.paused = false;
    // 清场并按固定队形摆放敌人（一列，间距 70 < CHAIN_JUMP_RANGE 200）
    g.enemies.clear(true, true);
    g.projectiles.clear(true, true);
    for (let i = 0; i < 4; i++) g.spawnEnemy();
    const list = g.enemies.getChildren();
    const px = g.player.x, py = g.player.y;
    list.forEach((e, i) => {
      e.setPosition(px + 220 + i * 70, py);
      e.moveSpeed = 0;
      e.hp = 1e7; e.maxHp = 1e7;
      if (e.defense) e.defense.defense = 0;
      e.body && e.body.reset && e.body.reset(px + 220 + i * 70, py);
    });
    // 只留前两个敌人，避免多余目标干扰
    while (g.enemies.getChildren().length > 2) {
      const extra = g.enemies.getChildren().pop();
      extra.destroy();
    }

    const log = { chainFx: 0, chainDmg: 0 };
    const onFx = () => { log.chainFx++; };
    const onDmg = () => { log.chainDmg++; };
    g.events.on('chain-fx', onFx);
    g.events.on('chain-damage', onDmg);

    g.stats.hasChain = true;
    g.stats.projectileCount = count;
    const t1 = g.enemies.getChildren()[0];
    g.player.fireLightning({ x: t1.x, y: t1.y });

    await new Promise(r => setTimeout(r, 400));
    g.events.off('chain-fx', onFx);
    g.events.off('chain-damage', onDmg);
    const hpLeft = g.enemies.getChildren().map(e => Math.round(e.maxHp - e.hp));
    return { count, ...log, hpLeft };
  }, count);

  const one = await page.evaluate(() => 1);
  console.log('单发:', JSON.stringify(await run(1)));
  console.log('双发:', JSON.stringify(await run(2)));
  await b.close();
})();
