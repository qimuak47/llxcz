# GameScene 拆分：方案与执行记录

> 本文档由两份材料合并而成：
>   · 原《GameScene 拆分方案》（2026-11-27 写的事前计划，见 §2，原文保留）；
>   · 原《拆分进度》（逐步骤的执行日志，已并入 §3）。
>
> 分开写的问题：计划里写着「8935 行、预计降到 1500 行、模块 A–J」，
> 而实际结果是 5379 行、8 个系统、模块划分也与计划不同。
> 两份分开存，读者无法判断哪句是当初的设想、哪句是已发生的事实。
> 合并后按「结果 → 依据 → 过程 → 现状」组织。
>
> 后续的**状态迁移**（把字段从 GameScene 搬进系统）是另一个主题，
> 独立记录在 `GameScene-state-migration-plan.md`，不在本文范围。

## 1. 结果概览（截至 2026-11-28）

| 指标 | 计划起点 | 拆分前 | 现在 |
|---|---|---|---|
| GameScene 行数 | 8935 | 7076 | **5379** |
| 已抽出系统 | 0 | 6 | **9** |

抽出的系统：

| 系统 | 行数 | 职责 | 对应计划模块 |
|---|---|---|---|
| PauseController | 104 | 暂停 / HUD 显隐 / ESC 遮罩 | F（部分） |
| FxSystem | 244 | 粒子池 / 飘字池 / 弧光 / 震屏 | I |
| CombatResolver | 139 | 遍历快照 / 目标收集 / 最近目标 / 范围计数 | A |
| ThunderMarkSystem | 291 | 引雷印叠层 / 引爆 / 殉爆 / 传导 | B |
| DeathRewardSystem | 425 | 死亡结算 / 掉落 / 击杀计数 | C |
| LevelUpSystem | 184 | 三选一展示与结算 | F（部分） |
| ShopSystem | 1118 | 坊市开店 / 购买 / 箭头 | H |
| SpellEffectSystem | 1453 | 法术效果落地 / 范围结算 / 场域 | D |
| TreasureSpecials | 328 | 法宝 8 种特效 | E（部分） |

### 计划 vs 实际：差异说明

| 计划中的模块 | 实际结果 |
|---|---|
| A CombatResolver | ✅ 已抽出，但只迁了「查询类」方法；伤害落地留在 SpellEffectSystem |
| B ThunderMarkSystem | ✅ 按计划 |
| C DeathRewardSystem | ✅ 按计划 |
| D SpellEffectSystem | ✅ 已抽出，是最大的一块（1453 行） |
| E TreasureSystem 扩展 | ⚠️ 只抽了 `runTreasureSpecial`（TreasureSpecials），其余仍在 GameScene |
| F OverlayController | ⚠️ 只抽了 PauseController 与 LevelUpSystem，未合并成一个控制器 |
| G TribulationSystem | ❌ 未做（天劫逻辑仍在 GameScene） |
| H ShopSystem | ✅ 按计划 |
| I FxSystem | ✅ 按计划 |
| J SpawnSystem | ❌ 未做（波次生成仍在 `updateSpawning`） |
| 计划外新增 | TreasureSpecials（原计划并进 TreasureSystem） |

**另外**：计划里的「GameCtx 统一上下文对象」没有采用，实际用的是**每个系统一个 host 接口 + getter 注入**。
原因：GameCtx 会把所有系统绑成一个大对象，而 host 接口能让每个系统只声明自己真正需要的东西，
依赖关系在接口定义上就能读出来。

### 与计划的偏差总结

- **实际收益略低于计划**：计划预计降到约 1500 行，实际 5379 行。
  原因是计划低估了「事件接线」与「主循环编排」的体积 —— 这两块本来就该留在场景里。
- **收益主要来自消除重复实现**，而不是行数：拆分过程中修掉了
  `countEnemiesInRadius` 无限递归、14 个无发出方的死监听器（409 行）、
  以及境界成长与拿卡耦合等真实缺陷。

## 2. 计划依据（2026-11-27 原文，未改动）

> 以下是拆分开始前写的方案原文，**一个字没改**，只把标题层级降了 2 级。
> 因此它内部的「1. / 2. / 3.」与本文档的章节号不连续，这是刻意保留的历史状态。
> 对照「计划 vs 实际」请看 §1 的差异表。

### GameScene 拆分方案

> 基于 GameScene.ts（8935 行，120 个方法）的静态依赖分析：方法体内的 this.X 引用，分为“调用的方法”和“读写的字段”。
> 依赖是静态推断的结果：箭头函数、事件回调里的间接调用可能漏算，动手前请以 tsc 为准。

#### 1. 现状：依赖热点

| 方法 | 被调用方数 | 说明 |
|---|---|---|
| onEnemyHit | 15 | 所有伤害来源的统一入口 |
| onEnemyDeath / onDiscipleDeath / onAncestorDeath / onEnvoyDeath | 12–16 | 4 套死亡处理，调用方几乎完全重叠 |
| setHudVisible / pauseForOverlay / resumeGame | 7–8 | 覆盖层流程 |
| thunderStackCap / detonateThunderOnDeath | 5 | 雷印记 |

**核心耦合：** applySpellEffect、countEnemiesInRadius、applyRust、bounceEarthBurst、applyArcDamage、runTreasureSpecial、applyTreasurePassiveStats、detonateFireTalisman 这些方法里，各自都手写了一份“遍历四组实体 → onEnemyHit → 按类型分派死亡”的流程。拆分前必须先把这部分收拢。

**超大方法：** setupEvents 1133 行、update 660 行、applySpellEffect 555 行、setupCollisions 443 行、paintArena 290 行、runTreasureSpecial 275 行。

#### 2. 目标模块与归属

##### A. CombatResolver（第 0 步，地基）
- 新增 `damageTarget(t, dmg, color, element)`：内部依次走 onEnemyHit 和按类型的死亡分派。
- 新增 `forEachTargetInRadius(x, y, r, fn)`：统一遍历 enemies / disciples / ancestors / envoys / godHand / woodDragons。
- 迁入：onEnemyHit、applyHitMarks、resolveReaction、applyRust、applyArcDamage、countEnemiesInRadius、nearestTargets、dealEarthWallDamage、distributeSharedFateDamage、bounceEarthBurst、applyVortexBasicBonus
- 字段：enemies、disciples、ancestors、envoys、godHand、woodDragons、snapshotOf、splashOverflow

##### B. ThunderMarkSystem
- 迁入：applyThunderMark、applyBasicAttackThunderMark、thunderStackCap、consumeThunderMark、detonateThunderOnDeath、drawThunderBurst
- 字段：thunderDeathBlastActive
- 依赖：A（伤害）、FxSystem

##### C. DeathRewardSystem（死亡 / 掉落 / 击杀）
- 迁入：onEnemyDeath、onDiscipleDeath、onAncestorDeath、onEnvoyDeath、onGodHandDeath、addKill、healOnKill、queueHealFloat、grantEnvoyReward、spawnAncestor、spawnInnerDisciple
- 字段：kills、coin、gems、discipleKills、outerDiscipleKills、godHandKills、healFloat*
- 依赖：B（死亡引爆）、E（dropTreasure）、G（天劫结束）、H（showShopArrow / spawnShopBeside）
- 注意：onGodHandDeath（132 行）耦合了天劫、商店、胜利三块，建议先拆成 3 个子函数再迁。

##### D. SpellEffectSystem
- 迁入：applySpellEffects、applySpellEffect、pushFrostPatch、meltFrostPatch、frostBurstBonus、emitStorm、tryDeflectProjectile、updatePullFieldDispel、tickEvolvedDrainRegen、playerInEvolvedDrain、isRooted、updateFireTalismans、detonateFireTalisman、drawFireTalisman、removeFireTalisman
- 字段：frostPatches、fireTalismans、fireVortices、pullFields、pullDispelAcc、evolvedDrainZones、earthWalls、counterMarks
- 依赖：A、B、FxSystem
- applySpellEffect 内部按 effect.type 再拆成按类型的处理表。

##### E. TreasureSystem 扩展（现有 systems/TreasureSystem.ts）
- 迁入：dropTreasure、collectTreasure、trySynthesize、checkAutoSynthesis、showSynthesisTip、updateTreasureSpecials、triggerTreasureSpecial、runTreasureSpecial、showTreasureTriggerTip、playHealBurst、applyTreasurePassiveStats、buySpiritTreasure、meltTreasure
- 字段：treasureSpecialTimers、lastTreasureMaxHpBonus、runSpiritTreasures、spiritTreasureEntities
- 依赖：A、C（runTreasureSpecial 会调 onGodHandDeath，改走 A.damageTarget 即可解除）

##### F. OverlayController（暂停 / 升级 / 结算）
- 迁入：pauseForOverlay、resumeGame、togglePause、showPauseOverlay、clearPauseOverlay、setHudVisible、applyUiInput、showUpgradeChoices、selectUpgrade、confirmUpgradeCard、showTribulationReward、selectTribulationUpgrade、rollTribulationUpgrades、gainXP、collectGem、playLevelUpFx、showVictory、onPlayerDeath、snapshotDamageWithLevels、showIntro
- 字段：paused、pauseOverlay、upgradeOverlay、hudVisible、pendingLevelUps、level、xp、xpToNext
- 依赖：无下游。被 C、G、H 调用，是最适合先拆的叶子模块。

##### G. TribulationSystem（天劫 / 精英 / 死斗）
- 迁入：getTribulationInterval、spawnEnvoy、spawnGodHand、spawnBoss、createTribulationWalls、endTribulation、deathStrifeMul、deathStrifeElementReduction、deathStrifeElementLayer、activateMagneticBurst、tickMagneticBurst
- 字段：tribulationActive、tribulationTimer、tribulationCount、tribulationWalls、currentEnvoy、currentBoss、bossSpawned、envoyRoundKills、deathStrifeStacks、deathStrifeTime、finalPhase、magicDesolation
- 依赖：F（奖励弹窗）

##### H. ShopSystem
- 迁入：spawnShop、spawnBlueShop、spawnShopBeside、openShop、selectShopUpgrade、openSpecialShop、closeSpecialShop、openBlueShop、clearBlueShopAnnounce、addShopIntervalPenalty、showShopArrow、clearShopArrowAt、updateShopArrows、updateShopArrowTransform
- 字段：shops、shopArrows、shopTimer、shopCost、shopIntervalBonus、shopTipCooldown、blueShopAnnounce
- 依赖：F（覆盖层）、E（buySpiritTreasure、meltTreasure）

##### I. FxSystem（纯表现，无玩法依赖）
- 迁入：drawLightningArc、drawHitFx、hitFxTexture、updateHitParticles、shakeSpell、showHealFloat、updateFloatTexts、emitParticle / emitHitParticle / emitFloatText（字段式函数）
- 字段：hitParticles、hitFxPool、floatTexts、floatTextPool

##### J. SpawnSystem
- 迁入：spawnEnemy、spawnDisciple、spawnPosAtEdge、spawnTimer
- 依赖：magicDesolation（读 G）

##### 留在 GameScene
create、update（只做调度）、setupCollisions / setupEvents（按模块拆成 registerXxx）、drawArena / paintArena（可单独移到 utils/arenaArt.ts）、refillProjBuf。

#### 3. 模块依赖图（无环）

```
Fx  ←  Combat(A)  ←  ThunderMark(B)
         ↑   ↑            ↑
 SpellEffect(D)  Treasure(E) ← DeathReward(C) → Tribulation(G) → Overlay(F)
                     ↑                 ↓                          ↑
                  Shop(H) ─────────────┴──────────────────────────┘
```
目前唯一的环：A 和 C 互相引用（命中 → 死亡 → 引爆 → 命中）。解法：C 通过事件 `'target-died'` 订阅，A 只负责发事件。

#### 4. 共享上下文

```ts
interface GameCtx {
  scene: GameScene;             // add / tweens / cameras / time / physics
  player: Player;
  stats: PlayerStats;
  groups: { enemies; disciples; ancestors; envoys };
  boss: { godHand?: GodHand; woodDragons: WoodDragon[] };
  fx: FxSystem;
  combat: CombatResolver;
  overlay: OverlayController;
}
```
各系统通过构造函数接收 ctx。按依赖顺序在 create() 里装配，update() 只依次调用各系统的 tick(dt)。

#### 5. 实施顺序（每步都可独立提交、可回归）

1. **FxSystem**：纯表现、零玩法风险，用来练手和验证 ctx 方式。
2. **OverlayController**：叶子模块，迁移量约 450 行。
3. **CombatResolver + damageTarget**：先在原文件里把 8 处手写的分派替换成 damageTarget，验证通过后再迁出。**这是收益最大的一步。**
4. ThunderMark → DeathReward（引入 'target-died' 事件解环）
5. Shop、Tribulation
6. SpellEffect、Treasure（最大的两块，放在地基稳定后做）
7. 最后拆 setupEvents / setupCollisions / update

预计 GameScene 能降到约 1500 行。

#### 6. 回归保障

- 每步跑 `tsc --noEmit`，再跑已有的 Playwright 探针：最近目标、先天灵宝、光环 / 中毒 / 集体死亡计数。
- 探针每轮重设 `gs.xpToNext = Number.MAX_SAFE_INTEGER`，避免升级弹窗导致空跑。
- 探针依赖的 `gs.spawnEnemy`、`gs.buySpiritTreasure`、`gs.stats`、`gs.player` 需要在 GameScene 上保留转发，或者同步修改探针。


## 3. 执行记录

按提交顺序，每步都可独立回归。提交号见 git log。

### 3.1 第 1 步 · FxSystem（d645429）

粒子池 / 飘字池 / 弧光 / 震屏迁出。纯表现层、零玩法风险，用来验证「host 注入」这套做法可行。

### 3.2 第 2 步 · PauseController（f0b7306）

暂停状态、HUD 显隐、ESC 遮罩迁出。GameScene 保留 `paused` / `hudVisible` 的 getter/setter 转发，
外部读写路径零改动。

### 3.3 第 3 步 · 死亡分派统一 + CombatResolver（f2906a4 / 6b7c05b / a614139）

- 先统一死亡分派 `dispatchDeath`，合并 14 处手写的 `instanceof` 四连分支；
- 再新增 `collectTargets`，合并 14 处「四组实体拼数组」的写法；
- 最后抽出 CombatResolver：遍历快照 `snapshotOf`、目标收集、最近目标、范围计数。

**注意**：`snapshotOf` 复用缓冲这件事必须保留 —— 直接遍历 Group 内部数组会在实体销毁时跳过后续元素
（历史 bug：12 只同帧被打死只结算 7 只）。

### 3.4 第 4 步 · ThunderMarkSystem（2f583fc / 15a3a43）

- 引雷印的叠层、定时引爆、死亡殉爆、传导迁出；
- `onGodHandDeath`（132 行）先拆成「末法 / 决战 / 胜利」三个子函数再处理。

### 3.5 第 5、6 步 · DeathRewardSystem / LevelUpSystem / ShopSystem

死亡奖励与掉落、升级三选一、坊市开店与购买分别迁出。
**这三个文件当时创建了但没有入库**，导致仓库 HEAD 编译不过，直到第 7 步的提交才一并补交。

### 3.6 第 7 步 · SpellEffectSystem（735a310）

迁出范围：GameScene 原 2880–4172 行（`emitStorm` → `updatePullFieldDispel`，约 1293 行），
GameScene 由 7076 行降到 5918 行，新增 `SpellEffectSystem.ts`。

迁入的方法：

```
applySpellEffects / applySpellEffect / pushFrostPatch / meltFrostPatch
pullFieldDamage / pullFieldBurst / updatePullFieldDispel
playerInEvolvedDrain / tickEvolvedDrainRegen / resolveCounterMark / frostBurstBonus
applyVortexBasicBonus / applyPlayerDebuff / isRooted
damageInRadius / damageGodHandIfInRange / damageWoodDragons / damageCone / damageInRect
applyRust / emitStorm / bounceEarthBurst / splashOverflow
```

做法（与 ThunderMarkSystem / ShopSystem 同一套口径）：

- `SpellEffectHost` 注入 scene / add / tweens / time / cameras / combat / emitParticle，
  以及 getPlayer / getStats / getGodHand / getWoodDragons / getElapsed 与各组引用；
- `frostPatches` / `counterMarks` / `pullFields` / `pullDispelAcc` / `evolvedDrainZones` 字段**仍留在 GameScene**，
  通过 getter 读写（这就是 §5 状态迁移要解决的问题）；
- `onEnemyHit` / `dispatchDeath` / `applyThunderMark` / `emitFloatText` / `showHealFloat` / `shakeSpell` /
  `drawLightningArc` 由 host 回调注入，本模块不反向依赖死亡奖励与天劫推进；
- GameScene 保留同签名 private 转发方法，外部调用点零改动。

顺带修掉的隐患：

- `countEnemiesInRadius` 原来写成 `return this.countEnemiesInRadius(...)` 的**无限递归**，改为委托 `this.combat`；
- 迁移时误删的 `nearestTargets` 空壳已补回（落雷 / 千机飞刃两处仍在调用）。

同一提交还做了两件与拆分无关的事：**境界成长与拿卡解耦**（`onLevelUp` 只由真实升级调用），
以及沧溟引潮驱散间隔调整（基础 4→3.3 秒，每层 −0.5→−0.4 秒）。

### 3.7 收尾四项（aa212d3）

| 项 | 内容 | 结果 |
|---|---|---|
| 1 | 删除 14 个无发出方的事件监听器 | −409 行；同时清掉 47 个失效 import 与事件名清单 |
| 2 | 抽出 `TreasureSpecials`（法宝 8 种特效） | GameScene −248 行 |
| 3 | `create()` 的状态重置抽成 `resetRunState()` | create 346 → 272 行 |
| 4 | `update()` 按阶段拆成 14 个方法 | 655 → 27 行编排 |

第 1 项删掉的监听器（`spell-thunder` / `spell-vine` / `spell-metal` / `spell-shop-*` / `godhand-earth`）
与 `applySpellEffect` 的同名分支是**两份实现**，改一处漏一处就会出 bug —— 这是本轮最实在的收益。

第 4 项验证方式值得记下来：把 14 个阶段方法的函数体按调用顺序拼接，与 git HEAD 的 `update()` 逐行比对，
确认 613 行有效代码**完全一致**后才提交。这个过程抓出两处问题：

- 漏了一行注释（`// 神之手更新和死亡检测` 正好落在两个切片边界上）；
- 我自己把 `moveX/moveY` 赋值插进了 `if (joystick.isEnabled())` 块内部，导致桌面端玩家无法移动 ——
  逐行比对查不出这种「位置对但缩进错」的问题，是靠实跑发现 `moveX` 恒为 0 才暴露的。

### 3.8 神之手相关修复（3480167）

实机反馈：千机飞刃打不到神之手。根因是索敌走 `collectTargets()`，而它只返回四类 `SpiritTarget`，
神之手是场景上的独立字段。最终战只有神之手时，飞刃**一枚都不射**。

修复：新增 `CombatResolver.nearestAimPoints()`（含神之手，只回答「往哪打」，不参与伤害结算），
千机飞刃与九霄雷引改用它；同时让 `GodHand.takeDamage` 支持 `ignoreDefense` / `ignoreElementReduction`，
使进化飞刃的穿透对神之手生效（末法魔化仍只由 `ignoreAllReduction` 跳过）。

## 4. 当前结构

| 方法 | 行数 | 说明 |
|---|---|---|
| setupEvents | 652 | 33 个事件注册（原 1081 行 / 47 个，其中 14 个是死的） |
| setupCollisions | 441 | 18 个碰撞回调 |
| paintArena | 288 | 纯绘制（9 段） |
| create | 272 | 搭场景 |
| resetRunState | 80 | 重置 46 个字段 |
| update | 27 | 只做编排，14 个阶段方法各自 20~86 行 |

GameScene 共 5379 行 / 约 130 个方法 / 93 个字段。

## 5. 后续

### 5.1 拆分侧（收益递减，暂不做）

| 剩余目标 | 行数 | 判断 |
|---|---|---|
| setupEvents | 652 | 纯接线，按域拆成 registerXxx 只是把一长串搬成几串，收益有限 |
| setupCollisions | 441 | 同上 |
| paintArena | 288 | 纯绘制，可抽 `ArenaPainter`，纯粹为减行数 |
| TribulationSystem（计划 G） | — | 天劫推进仍未抽出，是剩余最大的一块**领域逻辑** |
| SpawnSystem（计划 J） | — | 波次生成仍在 `updateSpawning` |

结论：**再往下拆主要是为行数而拆，不建议**。真正还有价值的是 G（天劫），但它与神之手、神使、死战 BUFF 高度耦合，风险高于收益。

### 5.2 状态侧（下一个主题）

逻辑搬完了，但状态没搬：GameScene 仍有 93 个字段、107 行 host 接线，
其中一批字段只服务单个系统。
详细盘点与分阶段计划见 **`GameScene-state-migration-plan.md`**。
