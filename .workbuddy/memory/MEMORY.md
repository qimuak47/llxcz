# 项目长期约定（llxcz / 老雷幸存者）

## 验证（用户要求：快，不做全量回归）
小改 = `tsc --noEmit` + 一条靶向脚本。**A 道**（1 s，不开浏览器）esbuild 打包 `.verify-x.ts` → node，`SpellConstants/EnvoyTuning/SpellRuntime/MarkSystem/UpgradeSystem` 可直连；**B 道**（必须引擎）`scripts/probe-harness.mjs`，`openGame` ≈ 23 s → 一批只开一次、dev server 只启一次。截图只在视觉是交付物时拍，先写判据，拍前 `clearAnnouncements()`。

## 交付
- **开工与打包前先 `git fetch origin --prune` 核对 `origin/main`**：不要在落后远端的分支上打包（曾因此漏掉 `086b898` 人形五行特性）；`git checkout <commit> -- f` 会顺带 stage 文件。
`npm run pack`（**PowerShell**；Bash 下小写 `d:\` 触发 Vite 大小写错误）→ `dist/老雷幸存者-<版本>-<时间戳>.html`；版本号唯一 `src/version.ts`。

## 架构
- 场景间走事件总线；外部监听器与自己 launch 的场景在 `shutdown` 清理；持续对象 `create()` 清空。
- 派生数值只有一份来源；同一机制一份实现、同一数值一处定义。
- 逻辑时间用 `update(dt)`，不用 delayedCall 链。
- `SpellRuntime / SpellConstants / EnvoyTuning / MarkSystem / UpgradeTier` 必须 Phaser-free。
- 唯一 `switch (spell.type)` 在 `planSpell`；`applySpellEffect` 只按 `kind` 落地，**不按 id / type / 显示名分发**。
- 改 `element` 同时改相克、五行印记、表现主色。显示品阶由 `maxStacks` 派生，不改 `rarity`。

## 陷阱
- **已移除功能红线**：未经用户明确要求，严禁在 `src/` 恢复或新增任何已隔离/删除功能（如论星武会 Arena/武会/竞技场、经典 MenuScene）的 UI、存档字段、常量、接口或注释；`archive/` 仅留档不可被 `src/` 引用。注意 `GameScene.paintArena/drawArena` 是世界底图函数，勿误伤。
- `player-hit` 复用（护盾恢复也 emit）→ 判 `amount > 0`。自损不走 `takeDamage`，走 `hpCost` + 保底 1 血。
- 偏转先结算伤害与状态再 `deflect()`。debuff「层」是独立实例数组。净化按层不整条清。
- 场域 DoT 不挂印记；印记只挂妖兽；反应伤害是独立乘区。
- 地面场域按 tick 结算；同一属性不许补间与逐帧代码同时写。
- `getSpellDamage` 不标 `damageMul` 会回退 ×1。免伤要跳过 `takeDamage`。
- 上限属于「玩家这局的法术」：`addThunderMark(..., maxStacks)` 由施加点传。
- **1×1 底图 `setCircle(r,0,0)` 判定圈偏右下 (r−0.5)**，正解 `0.5−r`；`Player` 已回正（`PLAYER_BODY_RADIUS=14`），其余实体仍是旧写法（已知遗留）。
- 细小弹道光晕会堵死安全缝 → `auraScale < 0.3`。
- 测试摆位置用 `setPosition + body.updateFromGameObject()`；`body.reset` 不走 offset。
- 坐标一律 `pointer.worldX / worldY`（`pointer.x / y` 是缓冲像素，DPR≥2 会翻倍）。
- Playwright 摸屏必须 `hasTouch: true`；无头 rAF ~1 Hz，计时断言用 `__P.step()`。

## 行尾
**判定一律用 `git cat-file blob HEAD:<path>` + 字节判断**：`grep -c $'\r'` / `git show | grep $'\r'` 在 Git Bash 下会误判（管道做行尾转换）。
HEAD 实测 **LF**：`Player / GameScene / DebuffSystem / SaveSystem / SpellEffectSystem / DeathRewardSystem / SpellProjectile / CinematicMenuScene / CodexScene / SpellRuntime / SpellConstants / SwordSpirit / EnvoyTuning`；
**CRLF**：`FireVortex / GameOverScene / ResultPanel / colors / ArenaScene / UpgradeSystem / UIScene`。改完文件按 HEAD 原始行尾还原，否则整文件假 diff。

## 关键口径
- 伤害统计五类互斥、和 = 总伤害；埋点唯一 `DamageStats.recordRaw`；绘制唯一 `ui/DamageBreakdown`；切页唯一 `ui/DamagePanelView`。明细 key 用 id，不用显示名。
- 坊市：红/蓝「离开」不销毁，挂 `SHOP_REENTER_CD = 2`；关闭唯一 `closeSpecialShop`；升阶费唯一 `spellUpgradeCost`，升阶必须同步 `takenUpgrades`、不调 `player.onUpgrade()`。
- 数值来源：初始值只在 `createInitialStats`（18 / 275 / `defenseAdd: 1`）；掉落唯一 `TREASURE_DROP`；剑灵 `getSpellInterval` 对 `summon+evolved` 锁 12 秒，寿命 30 秒（> 间隔 ⇒ 常驻满员）。
- 沧溟引潮（`shop_water4`，**改名不改 id**）：净化基础化，间隔 `pullDispelIntervalFor`（4 − 0.5×(层−1)，下限 0.5）；进化 = 落地按人数爆发 `500 + n×100`（绝对值，**数量结算前数**）。
- 引雷印：`thunderDuration = 1.4`；每层 0.4；传导不排除已挂印（叠层+刷新），两点间会永久互传；带印目标死亡在 136 px（325×0.42）殉爆、伤害 ×0.3。三条链同时跑是它占比过高的原因。
- 巨门化暗：魔免两池 —— `magicImmuneTimer`（+0.2/杀、上限 10）与 `darkHitImmuneTimer`（命中神使/神之手 +1 秒、**只一层**）；getter 取并集。
- **`bakeShapes` 的 offset 是一条 `translateCanvas` 指令**：绘制函数先 `g.clear()` 会把它一起清掉，内容回纹理 (0,0) 而 image 摆在 `(-offset,-offset)` → 整体偏左上（HUD 血条框体曾偏 3 px）。要么别 clear，要么别用 offset 定位。
- **`TweenManager.update()` 不收 delta**：内部读 `Date.now()` 并做 gap 节流；探针按帧推进必须等真实时间 > 16.7 ms。`scene.pause()` 会连带停 TweenManager，`resume()` 后需 `tweens.resumeAll()`。
- 灵石：吸附必须带**贴脸必收**兜底（`GEM_COLLECT_RADIUS = 22`），只靠 overlap 时一帧位移 > 判定圈直径会穿透 → 方向反转 → 灵石绕圈疯转；速度上限 720，`setCircle` 也要 `0.5 − r` 回正。
- 暂停两套：`PanelFrame.pauseScene` 走 `scene.pause('Game')`（`paused` 不置位）；ESC/三选一/坊市走 `pauseForOverlay`。UIScene 判暂停必须两者都看（爆种 CD 曾因此偷跑）。
- 死战 BUFF（`DEATH_STRIFE`，`EnvoyTuning`）：每 5 秒 +10%、**上限 10 层**（+100%）。倍率只有 `GameScene.deathStrifeMul()` 一处算法，节拍 / 最终波生成 / 神之手生成都读它；**泰山压顶也乘入**（按 maxHp 比例，不乘的话土行在死战里等于没吃到）。

## 美术
墨线（`#ded5c2`）+ `Art2D` 不透明填充；静态图烘焙一次；元素色唯一 `ELEMENT_COLORS`，专用色另开常量；同屏敌人主色亮度阶梯 ≥ 12%。
- **`bakeCanvasTexture` 返回的 key 自带 `art/` 前缀**，`add.image/mesh` 必须接返回值（或自己补 `art/`），传原 key 会静默拿到 `__MISSING` 绿黑棋盘，拉大后就是荧光绿框/灰黑涂抹。
- **需要渐变 / 阴影的整幅美术不能用 `bakeArt`**：它内部 `Graphics.generateTexture()` 走 Canvas，`fillGradientStyle` 是 WebGL 指令、**静默丢失**（v0.5 黑底事故、0.8.1 横幅与绶带）→ 用 `bakeCanvasTexture`。
- 烘焙画布必须**等于最终宽高比**，否则 `setDisplaySize` 会把内容压扁（横幅曾是 620×92 内容画进 256²，渲染成 21.6 px 细条）。
- 同一物体只能有一个缩放来源：容器 `setScale` 与子对象 `setDisplaySize` 二选一；`setScale` 会覆盖先前的 `setDisplaySize`。
- **容器的 `scrollFactor` 不传给子对象**（`GetCalcMatrix.multiplyWithOffset` 仍按子对象自己的值再减一次相机滚动），固定屏幕要 `root.list.forEach(c => c.setScrollFactor(0))`。
- **多帧烘焙的帧率按「视觉对称周期」算**，不按整圈：三瓣造型 120°、六块岩环 60°、正弦振翅 2π，`fps = 帧数 / 周期秒数`。用整圈算会因对称性出现**反向跳帧**；正弦开合在 8 个等距采样点上只有 5 种不同形状（f 与 4−f 相同），属正常。
- **`setTexture` 的 key 必须已烘焙**：受击闪白这类状态图要和常态**一起烘**，否则运行时拿到 `__MISSING`（一张空白纹理，不报错）。
- 每帧只同步「位置 / 旋转 / 缩放 / 贴图」的层不要留在 `Graphics` 里；但**懒重绘**（血条、空集合的装饰）仍用 Graphics —— 判据是「内容有没有变」，不是「是不是 Graphics」。
