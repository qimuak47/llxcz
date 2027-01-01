# AGENTS.md —— 老雷幸存者 协作约定

面向接手本仓库的 AI / 人。**开工前读这一份**；历史细节在 `.workbuddy/memory/`，不要一上来就翻。

---

## 0. 30 秒速览（硬约束）

| 项 | 做法 |
| --- | --- |
| 打包 | **PowerShell** 里 `npm run pack`（Bash 下 `d:\` 小写会触发 Vite 路径大小写错误） |
| 类型检查 | `npx tsc --noEmit`，必须 0 |
| 美术预览 | **不要用整局游戏当预览器**，用 §2 Step 2 的静态页（打开 < 1 秒） |
| 行尾 | 以 `git ls-files --eol <file>` 实测为准（当前 `GameScene` / `UIScene` / `Player` / `UpgradeSystem` / `colors` / `SpellRuntime` 等均为 LF，`utils/render.ts` 为 CRLF）。CRLF 文件用 `newline=''` 或 Edit 原地改 |
| 已移除功能红线 | **论星武会（Arena / 武会）**、经典 `MenuScene` 等已隔离/删除功能：禁止在 `src/` 恢复或重新添加相关 UI、存档字段、常量、接口或注释引用；`archive/` 仅历史留档、禁止被 `src/` 引用。非用户明确要求，严禁擅自复活已下线功能 |
| 引擎无关层 | `SpellRuntime / SpellConstants / EnvoyTuning / MarkSystem / UpgradeSystem` 不许 import Phaser |
| 唯一分派点 | `planSpell` 是唯一 `switch (spell.type)`；`applySpellEffect` 只按 `kind` 落地；`onEnemyHit` 是唯一印记施加点；`dispatchDeath` 是唯一死亡分派点 |
| 远端 | `main` = 源码；`gh-pages` = 线上试玩页（GitHub Pages 源）。**更新玩页用 `npm run release:web`，不是 push main** |
| 显示异常 | 先 `page.evaluate` 里 killTweens / 提 depth / 换坐标验证，**别改源码重建**（§6-C） |

---

## 1. 复盘：为什么 1 件美术 ≈ 4 件数值改动的时间（v0.8.11，约 90 分钟）

这一批里 1 / 2 / 3 / 5 是改常量、改一处判定、修一个 3px 偏移，合计二十分钟内解决。
第 4 项「巨门化暗美术」独占约 90 分钟。**不是画得慢，是反馈回路太长。**

按 90 分钟拆（事后估算）：

| 环节 | 耗时 | 性质 |
| --- | --- | --- |
| 读 `SpellFx` 的表现语言、接 `DarkDoorHost`、把 `resolveDarkBurst()` 从 `delayedCall` 回调里抽出来 | ~15 min | 必要成本 |
| 第一版三张纹理 → 第一张截图 → 排查「门被压扁 / 渐变丢失 / 整体偏位」→ 重画 | ~30 min | **其中 25 min 是重复踩已知引擎约束** |
| 细节雕刻：门钉列数与间距、拱顶半径、门缝冷光、石鼓、左右门扇明暗，8~10 轮截图 | ~25 min | **纯回路开销** |
| 爆炸表现：细环半径、8 条裂隙（中心留 18px 空洞）、8 团暗雾、反相闪、墨渍、粒子；裂隙空洞逼着回改裂隙发生器 | ~15 min | 一半是回路，一半是过度雕刻 |
| 动画节拍（0.55→1.06→1 的 scaleY、±1.4px 抖动、90ms 塌缩）+ 收尾 | ~5 min | 必要成本 |

**结论：真正「画」的时间约 15~20 分钟，50 分钟烧在验证回路，20 分钟烧在重复踩引擎约束。**

### 具体浪费在哪四个环节

1. **没写判据就开画。** 需求是「美化」，没有「门高多少 px、由哪几个剪影元素构成、玩家在 1 秒里应该读到什么」。目标模糊 ⇒ 只能靠截图一轮轮逼近，永远觉得「还能再好一点」。
2. **拿整局战斗当美术预览器。** `openGame` 要 23 秒（`GameScene.create` 每局重烘 2880×1620 底图），而暗门整段表现只有约 1.2 秒、还埋在一堆粒子里。单次反馈成本 40~60 秒，且细节根本看不清 ⇒ 同一处改 3 遍。
3. **元素级迭代。** 加一列门钉就截一张图、改一条裂隙再截一张。应该「整组一次写完，只截第一张」。
4. **引擎约束靠现场想起。** `bakeArt` 静默丢渐变、烘焙画布宽高比必须等于最终尺寸、`setScale` 覆盖 `setDisplaySize`、容器 `scrollFactor` 不传子对象——四条里任何一条都能让一版美术全部作废重画。

---

## 2. 美术任务 SOP（照做，别再自由发挥）

### Step 0 —— 先写判据，再写代码

动 `Graphics` / `ctx` 之前，在回复里固定这五项（缺一项就别开工）：

```
尺寸：设计宽高 ___ × ___，锚点 ___，超采样 ___×
构成：玩家能数出来的元素 ≤ 5 类（超出就砍）
配色：主色 ___（元素色取 ELEMENT_COLORS），专用色另开常量 ___
节拍：总时长 ___ ms，分 ___ 段，每段变化 ___
可见性：1× 下小于 3px 的细节一律不做；同屏互相遮挡的元素 ≤ 2 层
```

### Step 1 —— 可见性预算先过一遍

判断标准只有一句：**这一秒里玩家能记住什么？** 记不住的元素不写。
多帧动画的帧率按「视觉对称周期」算（三瓣 120°、六环 60°、振翅 2π），不按整圈。

### Step 2 —— 静态帧在独立页面定稿（关键，能省一半时间）

把绘制写成**纯函数** `draw(ctx, w, h)`：只依赖 2D 上下文和尺寸，不闭包 `scene`、不读全局。
然后开一个临时 HTML（不需要 Vite、不需要 dev server，双击即可）：

```html
<!doctype html><meta charset="utf-8">
<style>
  body{margin:0;background:#ded5c2;display:flex;flex-wrap:wrap;gap:24px;padding:24px;align-items:flex-start}
  figure{margin:0;text-align:center;font:12px ui-monospace,monospace;color:#3a3126}
  canvas{outline:1px solid #b9ae98}
</style>
<script>
// ① 粘贴纯绘制函数（和最终进 bakeCanvasTexture 的是同一份代码）
function draw(ctx, w, h) { /* ... */ }
// ② 1× 决定可读性，2× 是手机上（RENDER_SCALE=2）的实际清晰度；要看 4× 往数组里加 4
// 注意：脚本在 head 里执行时 document.body 还是 null，必须等 DOMContentLoaded
document.addEventListener('DOMContentLoaded', () => {
  for (const s of [1, 2]) {
    const c = document.createElement('canvas');
    c.width = 96 * s; c.height = 164 * s;
    c.style.width = c.width + 'px'; c.style.height = c.height + 'px';
    const ctx = c.getContext('2d'); ctx.scale(s, s); draw(ctx, 96, 164);
    const f = document.createElement('figure');
    const cap = document.createElement('figcaption');
    cap.textContent = `96×164 @${s}×`;
    f.append(c, cap);
    document.body.append(f);
  }
});
</script>
```

（这段已实测可跑：`errs: []`，1× / 2× 两张画布 `inkPx` 分别为 9934 / 39259。）
底色用宣纸 `#ded5c2`，这样对比度和游戏里一致；把 1× 那张截图给用户看，别给 4×。
静态帧定稿后才接线进场景，运行时只同步 position / scale / alpha / rotation，不逐帧重绘。

### Step 3 —— 一次性写完，只截第一张图

纹理 + 动画 + 接线一起落地，再开引擎。**不允许**「加一个元素 → 截图 → 再加一个」。
分区截图（`shotAround`）一次拍够：静态帧、峰值帧、消散帧，各一张，别回头补。

### Step 4 —— 拍前写判据，拍完立刻下结论

发截图前先写「这张图我要判断什么」（例：拱洞高宽比是否 1.15、门缝冷光是否被门钉压住）。
看完当场给「过 / 不过 + 改哪一处」，不要「再看看」「感觉还行」。

### Step 5 —— 30 分钟止损

单件美术超过 30 分钟仍未定稿 ⇒ 交出粗版（轮廓 + 主色 + 主运动对即可），把细节列成待办交用户裁决。
**能玩的粗版 > 完美的迟到版。**

---

## 3. 美术引擎约束速查（开工前扫一眼，别现场发现）

| 症状 | 根因 | 正解 |
| --- | --- | --- |
| 渐变 / 阴影凭空消失，只剩纯色块 | `bakeArt` 走 `Graphics.generateTexture()`（Canvas 路径），`fillGradientStyle` 是 WebGL 指令 | 需要渐变 / 图案 / 阴影 / 混合模式的整幅美术一律 `bakeCanvasTexture` |
| 纹理被横向压扁或拉成细条 | 烘焙画布宽高比 ≠ 最终显示宽高比，`setDisplaySize` 硬套 | 烘焙尺寸就按最终宽高比给（含超采样） |
| 尺寸改了没反应 / 突然变大变小 | 同一物体有两个缩放来源 | 容器 `setScale` 与子对象 `setDisplaySize` 二选一 |
| 固定屏幕的 UI 跟着相机跑 | 容器的 `scrollFactor` 不传给子对象 | `root.list.forEach(c => c.setScrollFactor(0))` |
| 内容整体偏左上，和框体差几 px | `bakeShapes` 的 offset 是一条 `translateCanvas` 指令，被绘制函数第一句 `g.clear()` 清掉 | 要么别 clear，要么别用 offset 定位（HUD 血条 3px 偏移即此） |
| 运行时拿到 `__MISSING` 空白纹理（不报错） | `setTexture` 的 key 还没烘 | 受击闪白等状态图与常态**一起烘** |
| 多帧动画倒着跳 / 抽帧 | 帧率按整圈算，没扣掉对称性 | `fps = 帧数 / 视觉对称周期秒数` |
| 特效贴图发虚 | 手机 `RENDER_SCALE = 2` | 烘焙 2× 超采样，`ctx.scale(2,2)` 后用设计坐标画 |

通用陷阱（非美术）：坐标一律 `pointer.worldX / worldY`（`pointer.x/y` 是缓冲像素，DPR≥2 翻倍）；摆位置用 `setPosition` + `body.updateFromGameObject()`（`body.reset` 不走 offset）；`TweenManager.update()` 不收 delta，内部读 `Date.now()` 并做 16.7ms gap 节流。

---

## 4. 验证分级（用户明确要求：快，不做全量回归）

小改 = `tsc --noEmit` + 一条靶向脚本，然后直接给结果。

- **A 道（~1 秒，不开浏览器）**：`npx esbuild .verify-x.ts --bundle --platform=node --format=cjs --outfile=.verify-tmp.cjs && node .verify-tmp.cjs`
  可直连 `SpellConstants / EnvoyTuning / SpellRuntime / MarkSystem / UpgradeSystem / DefenseSystem / TreasureSystem`。
- **B 道（必须引擎）**：`scripts/probe-harness.mjs`（`openGame / run / shotAround / shotFull / close / printReport`）。
  **一批只开一次**、dev server 只启一次；`openGame ≈ 23 s`。
- 无头 rAF 约 1 Hz：相位 / 计时用 `__P.step()` 同步 `update(1/60)`；判「是否在走」用 `> 0.01`，别断言真实秒数。
- 截图只在**视觉本身是交付物**时拍，拍前写判据，拍前 `clearAnnouncements()`。
- **探针命令行禁止接 `| tail`**（v1.2.24 踩坑，25 分钟 + 再次 6m35s）：
  `node probe.mjs 2>&1 | tail -30` 里 `tail` 要等 stdin 到 EOF 才吐字，而 Playwright 的
  `browser.close()` 后 Node 可能因 Chromium 子进程/句柄不退出 —— 脚本 35 秒就跑完且 18 条全 PASS，
  终端却在 110 秒超时转后台、6 分钟后被 kill 才把结果吐出来，表现就是「毫无反应」。
  做法：① 不接 `| tail`（要截断用 `| head -n 60`，读够就退）；② 探针结尾
  `try { await browser.close(); } catch {} finally { process.exit(0); }`；③ 每个阶段先 `console.log` 再跑下一段。
- **多视口不重开游戏**：同一 `page` 用 `page.setViewportSize()` 切尺寸（`window.resize` → `main.ts handleResize` → `game.scale.resize`，面板每次打开都重读 `viewW/viewH`）。
  3 个视口共用 1 次 `start('Game')`，总耗时 ≈ 35 秒；不要 3 个环境各等 26 秒开一局。
- **布局类小修先算后测**：纯坐标/高度改动先在纸上推边界再让探针确认一次。
  例（v1.2.24 先天灵宝空态，`halfH=88`）：副标题 −42..−26、正文 −4..+16、底部提示 65..79，互不相交。
- **小修先交付**：改完 + `tsc` 通过 + 算术依据即可回报，不要自选「全量扫描」；用户要看效果再给单张图。

---

## 5. 交付

1. `npx tsc --noEmit` = 0。
2. PowerShell `npm run pack` → `dist/老雷幸存者-<版本>-<时间戳>.html`；`vite build` 会清空 `dist/`，先备份历史产物再 `mv` 回。
3. 要更新线上试玩页（`https://qimuak47.github.io/llxcz/`）：`npm run release:web`。
   它 = `npm run pack` + 把 `dist/index.html` 提交到 `gh-pages` 分支再 push，用系统临时目录里的 detached worktree 完成，**不动工作区、不移动本地 gh-pages 引用**；内容与线上一致时自动跳过（不产生空提交）。手动 `git push origin main` 不会更新玩页。
4. 版本号唯一来源 `src/version.ts`，一次批次只递增一次。
5. 数值改动同步 `docs/老雷幸存者-法术数据汇总.md`（头部修订号 + 对应 §7.x）。
6. 日志追加 `.workbuddy/memory/YYYY-MM-DD.md`；`MEMORY.md` 保持精简（约 6KB），超了归并重写。

---

## 6. 复盘：v1.2.15「四件小改动花了一个多小时」

改动量本身很小（一个飘字、一个颜色、一处提示、两个数），时间几乎全烧在**验证回路**上。

| 环节 | 实际 | 其中可省 |
| --- | --- | --- |
| 同步远端 + 复验上一批（重建 `/tmp/pwb` 软链、跑 `ctrl.cjs`） | ~5 min | 0，必要 |
| ①「反弹」→「好球！」、④ 镇岳 40% / 月彩 35 回血 | ~5 min | 0，这就是全部真实工作量 |
| ② 暴击闪电改红 | ~25 min | ~10 min：不知道 `⚡` 的颜色由 emoji 决定 |
| ③ 坊市「灵钱不足」提示显示不全 | ~50 min | ~35 min：复现脚本 4 轮 + 渲染排查 8 个探针 |

### 具体浪费在哪五处

1. **拿「改源码 + 重新打包」当假设验证手段。** 一次 `npm run pack`（~13 s）+ 页面加载 ≈ 20 s；而 `page.evaluate` 在运行时插一个探针只要 1~2 s。八轮排查里至少五轮本可以原地验证。
2. **「对象在、就是不画」靠猜引擎。** 读了 `ContainerWebGLRenderer` / `GameObject.willRender`，一条都没用上；真正定位只花一次实验：`tweens.killAll()` 之后立刻可见 ⇒ 罪魁是**带 delay 的 alpha 补间**（`tweens.add({targets:[a,b], alpha:0, delay:1150})` 会让对象 alpha=1、visible=true 却整段不画）。
3. **每个探针都复制一份启动脚本。** `.shot/` 下堆了 10 个 `shop*.cjs`，每个都在重新处理 paused / 天意馈赠 / openShop 入口。
4. **复现条件没一次固化。** `openShop` 有三道闸（`paused`、`shopTipCooldown`、`upgradeOverlay`），GameScene 上还是 `private`，必须走 `s.shopSystem.openShop()`；开局还有「天意馈赠」盖着。这就是前四次跑空的全部原因。
5. **emoji 字符的颜色是浏览器说了算。** `⚡` 在 Chromium 里按彩色 emoji 渲染，`setColor('#ff3d3d')` 静默失效（采样仍是 emoji 黄 `254,191,19`）。

### 固化下来的规则（下次照做）

**A. 先复现，再改码 —— 探针脚本一次写对**

```js
// 坊市/面板类复现的最小开局：后面的探针都复用这段，别重写
await page.goto('file:///home/user/llxcz/dist/index.html');
await page.evaluate(() => window.PhaserGame.scene.start('Game'));
await page.waitForFunction(() => { const s = window.PhaserGame.scene.getScene('Game'); return s?.player && s?.stats; });
await page.evaluate(() => {
  const s = window.PhaserGame.scene.getScene('Game');
  if (s.giftOverlay) { s.giftOverlay.destroy(true); s.giftOverlay = undefined; }  // 开局三选一
  s.paused = false;                     // create 后是暂停态
  s.coin = 20; s.shopCost = 12;         // 先给够钱开门，再把 coin 调低测"不足"
  s.shopSystem.openShop({ x: s.player.x, y: s.player.y, used: false, destroy(){} });
});
```

**B. 三分钟不重建原则**

任何「是不是 X 导致的」假设，先在 `page.evaluate` 里改运行时状态验证（`setDepth` / `setAlpha` / `killAll` / 加一个纯色方块 / 换坐标），成立再动源码。一次重建只用来验证**已经想到的修法**，不用来试错。

**C. 显示异常 15 分钟排查卡（按顺序，别跳）**

1. 对象还在吗：display list 里有没有、`alpha` / `visible` / `depth`
2. 是位置问题吗：挪到屏幕正中再看
3. 是遮挡问题吗：`setDepth(2000)` + `children.bringToTop()`
4. **是补间/定时器在改它吗**：`s.tweens.killAll()` 后再截一张 ← v1.2.15 的真凶
5. 是子对象的问题吗：往同一容器里塞一个纯色 `Rectangle`
6. 以上都排除，才去读引擎源码

每步一张截图；15 分钟没结论 ⇒ 先换成已知能显示的写法（root 内平铺 `Text`）交付，别继续挖。

**D. 字符符号一律先验色**

彩色符号（⚡ ★ 之类）用 `bakeArt` 烘纯色多边形贴图，不要依赖 emoji 字形的 `setColor`；确实要用字符，写完立刻采样像素确认颜色。

**E. 提示类 UI 的三条固定写法**

- 图元常驻 `root`，每次显示先 `root.remove` 再 `root.add`（容器子对象**只按插入顺序渲染，`setDepth` 无效**）；
- 生命周期用 `time.delayedCall` + 独立淡出，**不要**用带 `delay` 的 alpha 补间；
- 底板尺寸按 `text.width/height` 现算，文案 `wordWrap` 限宽，别写死。

**F. 小批次拆两段计时**

数据/文案改动（几分钟）先做完并单独打包验证，再进 UI/渲染类问题。混在一起时，最后收尾会误以为「整批都很慢」，也不利于定位到底是哪类改动拖的。

**G. 环境差异别踩**

§0 的「用 PowerShell 打包」是针对用户本机 `D:\` 的 Windows 环境；在云主机（Linux，`/home/user/llxcz`）里 bash 直接 `npm run pack` 就正常，不需要 PowerShell，也不会触发路径大小写问题。接手前先确认自己在哪台机器上。
