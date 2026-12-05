/**
 * 无头核查：小工具产物里「伤害统计 → 分类明细」是否真的能用。
 *
 * 用途：线上有人反馈「细分没了」时，先跑这个取证再改代码。
 * 流程：加载 dist-xhs/index.html → 选掉开局「天意馈赠」→ 打 20 秒 →
 *       打开统计面板截图 → 点「普通攻击」行进明细页截图。
 *
 * 用法：node scripts/check-xhs-damage.mjs [产物入口，默认 dist-xhs/index.html]
 * 产物：/tmp/xhs-damage-overview.png、/tmp/xhs-damage-detail.png
 * 判定：明细页出现「雷电弹体 / 开火电弧」这类子项即正常；面板分类为 0 时本就不可点。
 */
import { chromium } from 'playwright';
import { resolve } from 'node:path';

const entry = process.argv[2] || resolve(process.cwd(), 'dist-xhs/index.html');
const url = entry.startsWith('file://') ? entry : `file://${resolve(entry)}`;
const exe = process.env.CHROME_PATH || '/usr/local/bin/chromium';

const browser = await chromium.launch({
  executablePath: exe,
  args: ['--no-sandbox', '--allow-file-access-from-files'],
});
const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));

await page.goto(url, { waitUntil: 'load' });
await page.waitForTimeout(3500);
await page.evaluate(() => window.PhaserGame.scene.start('Game'));
await page.waitForTimeout(3000);
await page.mouse.click(75, 495); // 开局「天意馈赠」第一张卡
await page.waitForTimeout(1500);
await page.waitForTimeout(20000); // 攒一点伤害

await page.evaluate(() => window.PhaserGame.scene.getScene('UI').showDamagePanel());
await page.waitForTimeout(1000);
await page.screenshot({ path: '/tmp/xhs-damage-overview.png' });

// 点第一行可下钻的分类（布局会随版本变，坐标写死容易失效，这里直接找命中矩形触发 pointerdown）
const picked = await page.evaluate(() => {
  const ui = window.PhaserGame.scene.getScene('UI');
  const frame = ui.damageFrame && (ui.damageFrame.content || ui.damageFrame.root);
  if (!frame) return 'no-frame';
  const rows = frame.list
    .filter((o) => o.type === 'Rectangle' && o.input && o.width > 100 && o.height < 60)
    .sort((a, b) => a.y - b.y);
  if (!rows.length) return 'no-row';
  rows[0].emit('pointerdown');
  return rows[0].width;
});
await page.waitForTimeout(1200);
console.log('picked row width:', picked);
await page.screenshot({ path: '/tmp/xhs-damage-detail.png' });

const state = await page.evaluate(() => {
  const v = window.PhaserGame.scene.getScene('UI').damageView;
  return { detailOpen: !!(v && v.drill) };
});
await browser.close();

console.log(JSON.stringify({ url, ...state, errors: errs.slice(0, 3) }));
console.log('截图：/tmp/xhs-damage-overview.png、/tmp/xhs-damage-detail.png');
if (!state.detailOpen || errs.length) process.exitCode = 1;
