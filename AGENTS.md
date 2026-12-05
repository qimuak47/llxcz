# AGENTS.md —— 老雷幸存者 协作约定

面向接手本仓库的 AI / 人。**开工前读这一份**；历史细节在 `.workbuddy/memory/`，不要一上来就翻。

---

## 0. 30 秒速览（硬约束）

| 项 | 做法 |
| --- | --- |
| 打包 | **PowerShell** 里 `npm run pack`（Bash 下 `d:\` 小写会触发 Vite 路径大小写错误） |
| 类型检查 | `npx tsc --noEmit`，必须 0 |
| 美术预览 | **不要用整局游戏当预览器**，用 §2 Step 2 的静态页（打开 < 1 秒） |
| 行尾 | 多数文件 CRLF（GameScene / GameOverScene / UIScene / UpgradeSystem / Player / colors…），少数 LF（SpellRuntime / SpellConstants / SwordSpirit / EnvoyTuning / utils/canvas）。Python 写文件用 `newline=''` |
| 引擎无关层 | `SpellRuntime / SpellConstants / EnvoyTuning / MarkSystem / UpgradeSystem` 不许 import Phaser |
| 唯一分派点 | `planSpell` 是唯一 `switch (spell.type)`；`applySpellEffect` 只按 `kind` 落地；`onEnemyHit` 是唯一印记施加点；`dispatchDeath` 是唯一死亡分派点 |
| 远端 | `main` = 源码；`gh-pages` = 线上试玩页（GitHub Pages 源）。**更新玩页用 `npm run release:web`，不是 push main** |
| 小红书小工具 | 适配分支 `tmp/xhs-minitool`：`npm run pack:xhs` → `dist/*-小红书.zip`，`npm run smoke:xhs` 冒烟。**主分支的数值 / 功能改动不会自动同步到已发布的小工具，必须重新打包并重新上传**；容器四条硬约束与踩坑见 `docs/小红书小工具发布手册.md` |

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

### 顺带承认的过度雕刻

1× 下门只有 96×164 设计像素，玩家看的是**轮廓 + 拱洞 + 门缝一道冷光 + 爆炸环**。8 团暗雾在 1.2 秒里互相覆盖、4 长 4 短裂隙分不出来，门钉第 4 列基本是自娱自乐。这些时间买不到可读性。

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

---

## 5. 交付

1. `npx tsc --noEmit` = 0。
2. PowerShell `npm run pack` → `dist/老雷幸存者-<版本>-<时间戳>.html`；`vite build` 会清空 `dist/`，先备份历史产物再 `mv` 回。
3. 要更新线上试玩页（`https://qimuak47.github.io/llxcz/`）：`npm run release:web`。
   它 = `npm run pack` + 把 `dist/index.html` 提交到 `gh-pages` 分支再 push，用系统临时目录里的 detached worktree 完成，**不动工作区、不移动本地 gh-pages 引用**；内容与线上一致时自动跳过（不产生空提交）。手动 `git push origin main` 不会更新玩页。
4. 版本号唯一来源 `src/version.ts`，一次批次只递增一次。
5. 数值改动同步 `docs/老雷幸存者-法术数据汇总.md`（头部修订号 + 对应 §7.x）。
6. 日志追加 `.workbuddy/memory/YYYY-MM-DD.md`；`MEMORY.md` 保持精简（约 6KB），超了归并重写。
7. 小红书小工具（独立产物线）：切到 `tmp/xhs-minitool` → `npx tsc --noEmit` → `npm run pack:xhs` → `npm run smoke:xhs` → 上传创服平台。主分支改过数值 / 功能后**必须重打重传**，流程见 `docs/小红书小工具发布手册.md`。
