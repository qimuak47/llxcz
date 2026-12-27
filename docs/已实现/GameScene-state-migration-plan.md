# GameScene 状态迁移方案（状态跟着逻辑走）

> 前 7 步已经把「逻辑」抽成 8 个系统（CombatResolver / ThunderMark / DeathReward / LevelUp /
> Shop / SpellEffect / TreasureSpecials / FxSystem），但「状态」仍留在 GameScene。
> 本文档盘点现状、给出迁移判据与分阶段计划，供后续实施。
>
> 数据采样：2026-11-28，GameScene.ts 5370 行。

## 0. 一句话结论

GameScene 现在兼着两个角色：**场景**和**状态仓库 + 接线板**。
把「只服务单个系统」的字段搬进对应系统后，加新功能不用再改三处（字段 / host 接口 / 接线）。

**但这件事优先级低于修 bug 和调平衡** —— 前 7 步已经解掉了最痛的逻辑耦合，
剩下的状态耦合是稳定的、不会继续恶化。要动就按本文档分阶段来，一次搬一个系统。

## 1. 现状数据

| 指标 | 数值 |
|---|---|
| GameScene 字段数 | **93** |
| host 接线（getter / setter） | **107 行**（56 getter + 26 setter + 24 箭头 getter + 1 箭头 setter） |
| resetRunState() 手工重置的字段 | **46** |
| 文件总行数 | 5370 |

### 1.1 外部读者很少（这是好消息）

| 外部模块 | 怎么读 GameScene |
|---|---|
| UIScene | 只读 4 个：level / kills / elapsed / player，其余全靠 ui-update 事件推送 |
| GameOverScene | **不读字段**，靠 scene.start("GameOver", {...}) 传参 |
| 存档 / 图鉴 | 通过 SaveSystem / 独立的 stats 对象 |

**结论：迁移风险主要在 GameScene 内部与系统之间，不在 UI 层。**

### 1.2 「只当盒子」的字段（GameScene 自己几乎不用）

下表是 GameScene 内引用次数最少的字段 —— 声明一次、接线一次，除此之外全由某个系统读写：

| 字段 | GS 自用 | 实际使用者 |
|---|---|---|
| shopCost | 1 | ShopSystem |
| blueShopAnnounce | 1 | ShopSystem |
| discipleKills | 1 | DeathRewardSystem |
| healFloatPending / healFloatAt | 1 | DeathRewardSystem |
| outerDiscipleKills | 1 | DeathRewardSystem |
| pullDispelAcc | 1 | SpellEffectSystem |
| shopIntervalBonus / shopTipCooldown | 2 | ShopSystem |
| shopArrows | 3 | ShopSystem |
| bossSpawned | 3 | DeathRewardSystem |
| specialShopCooldown | 3 | ShopSystem |

这些字段 GameScene 一次都没真正用过，纯属占位。

### 1.3 顺带发现的死字段

| 字段 | 说明 |
|---|---|
| tribulationInterval | 声明后**零引用**（getTribulationInterval() 是方法，不读它），可直接删 |

## 2. 迁移判据

### 2.1 该搬

- 只有 **1 个系统**读写；
- 纯标量 / 普通数组 / Map，不是 Phaser 对象；
- 生命周期与系统一致（每局重置，或随系统创建/销毁）。

### 2.2 不该搬

| 类型 | 例子 | 原因 |
|---|---|---|
| Phaser 显示对象 / 物理组 | enemies / disciples / projectiles / shops / spellProjectiles / earthWalls / fireVortices | 由 create() 创建、场景销毁时统一回收，搬走会让生命周期分裂 |
| 跨系统共享 | takenUpgrades（3 个系统用）、upgradeOverlay（2 个用） | 不属于任何单一 owner，硬搬会变成互相 import |
| 实体侧要读 | magicDesolation（6 个实体类读） | 实体不该反向依赖某个系统 |
| 玩家侧要读 | moveX / moveY / frameNearest | 已经是给 Player.update() 的入参，搬走要多一层间接 |
| 结算/存档要读 | kills / coin / gemsCollected / level | GameOverScene、SaveSystem 在用 |

### 2.3 半搬（推荐做法）

共享状态不物理搬迁，而是**明确 owner + 提供只读访问器**：

- takenUpgrades 归一个 RunProgress 纯数据对象，三个系统都持有它的引用；
- upgradeOverlay 归 OverlayController，其他系统通过方法操作而不是直接读写字段。

这一步需要设计决策，放在最后。

## 3. 分阶段计划

每个阶段都是一个独立的提交，互不依赖，可以随时停下。

### 阶段 1：ShopSystem（低风险，建议先做这个试水）

**目标**：把坊市相关的计时器与状态全部收进 ShopSystem。

| 字段 | 声明行 | GS 自用 | reset | 说明 |
|---|---|---|---|---|
| shopTimer | 477 | 4 | Y | 普通坊市生成计时 |
| blueShopTimer | 479 | 4 | Y | 蓝坊生成计时（3 分钟） |
| shopCost | 502 | 1 | Y | 当前购买价 |
| shopIntervalBonus | 492 | 2 | Y | 消费惩罚累计 |
| shopTipCooldown | 504 | 2 | Y | 提示冷却 |
| specialShopCooldown | 506 | 3 | **N** | 特殊坊市离开冷却 |
| shopArrows | 356 | 3 | Y | 指引箭头数组 |
| blueShopAnnounce | 485 | 1 | Y | 蓝坊提示文字 |

**改动点**

1. ShopSystem 增加对应私有字段，构造时初始化；
2. ShopHost 删掉这 8 组 getter/setter（约 16 行）；
3. `updateSpawning()` 里的两段坊市 tick（shopTimer / blueShopTimer）搬进 `ShopSystem.tickSpawnTimers(dt, canSpawn)`，GameScene 只调一次；
4. `resetRunState()` 里对应的 6 行删掉，改调 `shopSystem.reset()`；
5. GameScene 里直接读 shopTipCooldown / specialShopCooldown 的 3 处改成调系统方法。

**验收**

- tsc 0 错误、vite build 通过；
- 红坊按 25 秒 + 惩罚间隔出现；蓝坊 3 分钟一次；特殊坊市离开后冷却正常；
- 买卡后下次刷新变慢（消费惩罚生效）；箭头指向最近的坊市；
- 重开一局：所有计时器回到初始值。

**风险**：低。唯一要确认的是 `specialShopCooldown` 目前**不在** resetRunState 里，
需要确认这是有意（跨局保留）还是漏了 —— 搬迁前先问清楚，别把 bug 一起搬走。

### 阶段 2：SpellEffectSystem

**目标**：把持续场域 / 印记的状态收进系统。

| 字段 | 声明行 | GS 自用 | reset | 说明 |
|---|---|---|---|---|
| pullDispelAcc | 340 | 1 | N | 沧溟引潮驱散计时 |
| counterMarks | 332 | 6 | N | 罡气印记（Map） |
| frostPatches | 327 | 8 | N | 冰面数组 |
| pullFields | 334 | 6 | N | 牵引场域数组 |
| evolvedDrainZones | 346 | 4 | N | 草根汲取领域索引 |

**改动点**

1. 五个字段搬进 SpellEffectSystem，host 的 getFrostPatches / getCounterMarks / getPullFields /
   getPullDispelAcc / setPullDispelAcc / getEvolvedDrainZones 全部删除；
2. `updateGroundFields()` 里的遍历（冰面 update + 到期融化、场域 update + 回收、驱散 tick）
   整段搬进 `SpellEffectSystem.tickGroundFields(dt, targets)`；
3. `update()` 里罡气印记过期的那段（updateRunTimers 内）搬进系统；
4. shutdown 里清空这些数组的代码改调 `spellEffects.reset()`。

**验收**

- 残影寒潭：冰面生成、融化结算一次霜爆、进化附加「缺失血量」伤害；
- 沧溟引潮：场域 tick 伤害、站在场内按 3.3−0.4×(层数−1) 秒驱散、进化落地爆发；
- 罡气反震：印记 5 秒过期、按层数追伤；
- 草根汲取：站在领域内回血、投射物闪避。

**风险**：中。`updateGroundFields` 里的遍历顺序与 `damageStats.setTag/restoreTag` 边界不能变，
否则伤害统计的分类会漂移（这类问题很难在肉眼上发现）。搬迁时保持语句顺序原样。

### 阶段 3：DeathRewardSystem

**目标**：把击杀回血飘字与计数收进系统。

| 字段 | 声明行 | GS 自用 | reset | 说明 |
|---|---|---|---|---|
| healFloatPending | 519 | 1 | Y | 待显示回复量 |
| healFloatAt | 520 | 1 | Y | 上次飘字时间 |
| discipleKills | 508 | 1 | Y | 弟子击杀计数 |
| outerDiscipleKills | 539 | 1 | Y | 外门弟子计数 |
| bossSpawned | 390 | 3 | Y | 本局 boss 是否已生成 |
| currentBoss | 391 | 4 | Y | 当前 boss 引用 |

**注意**：`kills` / `coin` / `gemsCollected` **不要动** —— GameOverScene、SaveSystem、
ShopPanel 都在读，搬走会牵出一串只读需求。

**改动点**

1. 六个字段搬进 DeathRewardSystem；
2. `queueHealFloat()` 整体搬走（目前 GameScene 里只是转发）；
3. HUD 推送里读 `currentBoss` 的地方改成 `deathReward.getBossSnapshot()` 之类的只读方法；
4. resetRunState 对应 6 行改成 `deathReward.reset()`。

**验收**：击杀回血飘字合并窗口（0.4 秒）不变；boss 血条正确；弟子/老祖刷新节奏不变。

**风险**：中。boss 血条同时被 HUD 与天劫系统读，需要保留只读访问。

### 阶段 4：天劫（高风险，可只做一半）

| 字段 | GS 自用 | 建议 |
|---|---|---|
| tribulationTimer | 6 | 搬 |
| tribulationCount | 7 | 搬 |
| currentEnvoy | **12** | 搬，但要改 12 处引用 |
| tribulationActive | 10 | 搬 |
| envoyRoundKills | 8 | 搬 |
| envoyQueue | 1 | 搬 |
| finalPhase | 10 | 搬 |
| deathStrifeTime / deathStrifeStacks | 6 / 8 | 搬 |
| godHandKills | 5 | 搬 |
| discipleTimer / bossTimer | 4 / 4 | 搬（属生成节奏） |
| tribulationWalls | 6 | **不搬** —— 是 Graphics 数组（显示对象） |
| magicDesolation | 11 | **不搬** —— 6 个实体类在读 |

**风险**：高。`currentEnvoy` 在 12 处被引用，涉及天劫推进、HUD 推送、神使死亡、
神之手操纵线绘制。建议**分两次提交**：先搬纯数值（timer / count / roundKills），
确认无误后再搬 currentEnvoy。

### 阶段 5：共享状态（需要设计决策，暂不实施）

| 字段 | 使用方 | 建议 |
|---|---|---|
| takenUpgrades | LevelUpSystem / ShopSystem / DeathRewardSystem | 抽 RunProgress 纯数据对象，三方持引用 |
| upgradeOverlay | LevelUpSystem / ShopSystem | 归 OverlayController，用方法操作 |
| pendingLevelUps | LevelUpSystem / GameScene.gainXP | 归 LevelUpSystem，暴露 enqueue() |

这一阶段**不是搬字段，是改设计**，需要先定「谁拥有局内进度」这个模型，再动手。

## 4. 每个阶段的固定操作规程（SOP）

这套流程是从前 7 轮拆分里总结出来的，照做能避免大部分翻车：

1. **先确认基线**：`git status` 干净，`tsc` 0 错误。
2. **只搬字段，不改逻辑**：搬的时候保持语句顺序、缩进、注释原样。
3. **删接线**：host 接口与 create() 里的注入一起删，别留半截。
4. **改调用点**：用 grep 确认旧字段名**零残留**（包括注释里的提及）。
5. **静态验证**：`tsc --noEmit` + `vite build`，两者都必须 0 错误。
6. **逐行比对**（可选但强烈建议）：把搬迁后的方法体与 git HEAD 版本逐行 diff，
   确认除了已知替换外**一字不差**。这一步在 `update()` 拆分时抓出过漏行。
7. **运行时验证**：无头浏览器实跑，按该阶段的验收项逐条断言，不能只看「没报错」。
8. **一阶段一提交**，提交信息写清楚搬了哪些字段、验收结果。

## 5. 风险清单

| 风险 | 触发场景 | 应对 |
|---|---|---|
| 漏改调用点 | 字段在 10+ 处被引用 | grep 确认零残留；tsc 会兜住大部分 |
| 生命周期错位 | 字段搬走后 reset/shutdown 顺序变了 | 每个系统实现 `reset()`，在 resetRunState 里统一调用 |
| 伤害统计分类漂移 | 搬动了 setTag/restoreTag 的边界 | 保持语句顺序原样；用伤害统计面板对比搬迁前后 |
| 遍历顺序变化 | 场域 / 实体数组的遍历顺序影响同帧击杀 | 保持原顺序，尤其「倒序遍历 + splice」的写法 |
| 显示对象被提前销毁 | 把 Phaser 对象搬进系统 | 本文档已明确不搬显示对象 |
| 无测试兜底 | 全项目无单元测试 | 依赖第 7 步的运行时断言，逐项验证 |

## 6. 回归验证清单（每个阶段都要跑一遍）

- [ ] 开局 → 移动 → 自动攻击 → 击杀掉灵石 → 拾取升级；
- [ ] 升级三选一：选卡后属性正确、HUD 刷新；
- [ ] 逛红坊 / 蓝坊 / 特殊坊：开店、买卡、刷新、箭头指向；
- [ ] 天劫：神使降临、血条、击杀推进；
- [ ] 神之手：降临、巨石、火/雷攻击、死亡结算；
- [ ] 重开一局：所有状态归零（重点查计时器与数组）；
- [ ] 全程控制台零报错。

## 7. 工作量估算

| 阶段 | 搬迁字段 | 预计工时 | 说明 |
|---|---|---|---|
| 1 ShopSystem | 8 | **0.5 人日** | 低风险，适合试水 |
| 2 SpellEffectSystem | 5 | **1 人日** | 中风险，涉及 update 遍历 |
| 3 DeathRewardSystem | 6 | **1 人日** | 中风险，HUD 要只读访问 |
| 4 天劫 | 12 | **2 人日** | 高风险，建议拆两次提交 |
| 5 共享状态 | 3 | **1~2 人日** | 需要设计决策 |
| **合计** | **34** | **5.5~6.5 人日** | 含验证时间 |

做完 1~3（约 2.5 人日）：字段 93 → 约 74，接线 107 行 → 约 60 行。
做完 1~4：字段约 62，接线约 30 行。

## 8. 明确不做的

- **不搬 Phaser 显示对象与物理组**（生命周期归场景）；
- **不搬实体侧共享标志**（magicDesolation 等）；
- **不引入状态框架 / 事件总线**：那会把现在的显式依赖换成隐式的，反而更难查；
- **不改任何数值与玩法**：这是纯结构重构，行为必须完全一致；
- **不动 GameOverScene / SaveSystem 的读取路径**：kills、coin 等保持原位。

## 9. 顺带可做的小清理（不占阶段）

- 删除死字段 `tribulationInterval`（零引用）；
- 确认 `specialShopCooldown` 不参与每局重置是否有意；
- GameScene 里 `nearestTargets` 转发方法**已无任何调用方**（只剩它自己的定义与函数体，行 2518），可删；
