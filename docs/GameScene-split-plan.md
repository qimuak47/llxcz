# GameScene 拆分方案

> 基于 GameScene.ts（8935 行，120 个方法）的静态依赖分析：方法体内的 this.X 引用，分为“调用的方法”和“读写的字段”。
> 依赖是静态推断的结果：箭头函数、事件回调里的间接调用可能漏算，动手前请以 tsc 为准。

## 1. 现状：依赖热点

| 方法 | 被调用方数 | 说明 |
|---|---|---|
| onEnemyHit | 15 | 所有伤害来源的统一入口 |
| onEnemyDeath / onDiscipleDeath / onAncestorDeath / onEnvoyDeath | 12–16 | 4 套死亡处理，调用方几乎完全重叠 |
| setHudVisible / pauseForOverlay / resumeGame | 7–8 | 覆盖层流程 |
| thunderStackCap / detonateThunderOnDeath | 5 | 雷印记 |

**核心耦合：** applySpellEffect、countEnemiesInRadius、applyRust、bounceEarthBurst、applyArcDamage、runTreasureSpecial、applyTreasurePassiveStats、detonateFireTalisman 这些方法里，各自都手写了一份“遍历四组实体 → onEnemyHit → 按类型分派死亡”的流程。拆分前必须先把这部分收拢。

**超大方法：** setupEvents 1133 行、update 660 行、applySpellEffect 555 行、setupCollisions 443 行、paintArena 290 行、runTreasureSpecial 275 行。

## 2. 目标模块与归属

### A. CombatResolver（第 0 步，地基）
- 新增 `damageTarget(t, dmg, color, element)`：内部依次走 onEnemyHit 和按类型的死亡分派。
- 新增 `forEachTargetInRadius(x, y, r, fn)`：统一遍历 enemies / disciples / ancestors / envoys / godHand / woodDragons。
- 迁入：onEnemyHit、applyHitMarks、resolveReaction、applyRust、applyArcDamage、countEnemiesInRadius、nearestTargets、dealEarthWallDamage、distributeSharedFateDamage、bounceEarthBurst、applyVortexBasicBonus
- 字段：enemies、disciples、ancestors、envoys、godHand、woodDragons、snapshotOf、splashOverflow

### B. ThunderMarkSystem
- 迁入：applyThunderMark、applyBasicAttackThunderMark、thunderStackCap、consumeThunderMark、detonateThunderOnDeath、drawThunderBurst
- 字段：thunderDeathBlastActive
- 依赖：A（伤害）、FxSystem

### C. DeathRewardSystem（死亡 / 掉落 / 击杀）
- 迁入：onEnemyDeath、onDiscipleDeath、onAncestorDeath、onEnvoyDeath、onGodHandDeath、addKill、healOnKill、queueHealFloat、grantEnvoyReward、spawnAncestor、spawnInnerDisciple
- 字段：kills、coin、gems、discipleKills、outerDiscipleKills、godHandKills、healFloat*
- 依赖：B（死亡引爆）、E（dropTreasure）、G（天劫结束）、H（showShopArrow / spawnShopBeside）
- 注意：onGodHandDeath（132 行）耦合了天劫、商店、胜利三块，建议先拆成 3 个子函数再迁。

### D. SpellEffectSystem
- 迁入：applySpellEffects、applySpellEffect、pushFrostPatch、meltFrostPatch、frostBurstBonus、emitStorm、tryDeflectProjectile、updatePullFieldDispel、tickEvolvedDrainRegen、playerInEvolvedDrain、isRooted、updateFireTalismans、detonateFireTalisman、drawFireTalisman、removeFireTalisman
- 字段：frostPatches、fireTalismans、fireVortices、pullFields、pullDispelAcc、evolvedDrainZones、earthWalls、counterMarks
- 依赖：A、B、FxSystem
- applySpellEffect 内部按 effect.type 再拆成按类型的处理表。

### E. TreasureSystem 扩展（现有 systems/TreasureSystem.ts）
- 迁入：dropTreasure、collectTreasure、trySynthesize、checkAutoSynthesis、showSynthesisTip、updateTreasureSpecials、triggerTreasureSpecial、runTreasureSpecial、showTreasureTriggerTip、playHealBurst、applyTreasurePassiveStats、buySpiritTreasure、meltTreasure
- 字段：treasureSpecialTimers、lastTreasureMaxHpBonus、runSpiritTreasures、spiritTreasureEntities
- 依赖：A、C（runTreasureSpecial 会调 onGodHandDeath，改走 A.damageTarget 即可解除）

### F. OverlayController（暂停 / 升级 / 结算）
- 迁入：pauseForOverlay、resumeGame、togglePause、showPauseOverlay、clearPauseOverlay、setHudVisible、applyUiInput、showUpgradeChoices、selectUpgrade、confirmUpgradeCard、showTribulationReward、selectTribulationUpgrade、rollTribulationUpgrades、gainXP、collectGem、playLevelUpFx、showVictory、onPlayerDeath、snapshotDamageWithLevels、showIntro
- 字段：paused、pauseOverlay、upgradeOverlay、hudVisible、pendingLevelUps、level、xp、xpToNext
- 依赖：无下游。被 C、G、H 调用，是最适合先拆的叶子模块。

### G. TribulationSystem（天劫 / 精英 / 死斗）
- 迁入：getTribulationInterval、spawnEnvoy、spawnGodHand、spawnBoss、createTribulationWalls、endTribulation、deathStrifeMul、deathStrifeElementReduction、deathStrifeElementLayer、activateMagneticBurst、tickMagneticBurst
- 字段：tribulationActive、tribulationTimer、tribulationCount、tribulationWalls、currentEnvoy、currentBoss、bossSpawned、envoyRoundKills、deathStrifeStacks、deathStrifeTime、finalPhase、magicDesolation
- 依赖：F（奖励弹窗）

### H. ShopSystem
- 迁入：spawnShop、spawnBlueShop、spawnShopBeside、openShop、selectShopUpgrade、openSpecialShop、closeSpecialShop、openBlueShop、clearBlueShopAnnounce、addShopIntervalPenalty、showShopArrow、clearShopArrowAt、updateShopArrows、updateShopArrowTransform
- 字段：shops、shopArrows、shopTimer、shopCost、shopIntervalBonus、shopTipCooldown、blueShopAnnounce
- 依赖：F（覆盖层）、E（buySpiritTreasure、meltTreasure）

### I. FxSystem（纯表现，无玩法依赖）
- 迁入：drawLightningArc、drawHitFx、hitFxTexture、updateHitParticles、shakeSpell、showHealFloat、updateFloatTexts、emitParticle / emitHitParticle / emitFloatText（字段式函数）
- 字段：hitParticles、hitFxPool、floatTexts、floatTextPool

### J. SpawnSystem
- 迁入：spawnEnemy、spawnDisciple、spawnPosAtEdge、spawnTimer
- 依赖：magicDesolation（读 G）

### 留在 GameScene
create、update（只做调度）、setupCollisions / setupEvents（按模块拆成 registerXxx）、drawArena / paintArena（可单独移到 utils/arenaArt.ts）、refillProjBuf。

## 3. 模块依赖图（无环）

```
Fx  ←  Combat(A)  ←  ThunderMark(B)
         ↑   ↑            ↑
 SpellEffect(D)  Treasure(E) ← DeathReward(C) → Tribulation(G) → Overlay(F)
                     ↑                 ↓                          ↑
                  Shop(H) ─────────────┴──────────────────────────┘
```
目前唯一的环：A 和 C 互相引用（命中 → 死亡 → 引爆 → 命中）。解法：C 通过事件 `'target-died'` 订阅，A 只负责发事件。

## 4. 共享上下文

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

## 5. 实施顺序（每步都可独立提交、可回归）

1. **FxSystem**：纯表现、零玩法风险，用来练手和验证 ctx 方式。
2. **OverlayController**：叶子模块，迁移量约 450 行。
3. **CombatResolver + damageTarget**：先在原文件里把 8 处手写的分派替换成 damageTarget，验证通过后再迁出。**这是收益最大的一步。**
4. ThunderMark → DeathReward（引入 'target-died' 事件解环）
5. Shop、Tribulation
6. SpellEffect、Treasure（最大的两块，放在地基稳定后做）
7. 最后拆 setupEvents / setupCollisions / update

预计 GameScene 能降到约 1500 行。

## 6. 回归保障

- 每步跑 `tsc --noEmit`，再跑已有的 Playwright 探针：最近目标、先天灵宝、光环 / 中毒 / 集体死亡计数。
- 探针每轮重设 `gs.xpToNext = Number.MAX_SAFE_INTEGER`，避免升级弹窗导致空跑。
- 探针依赖的 `gs.spawnEnemy`、`gs.buySpiritTreasure`、`gs.stats`、`gs.player` 需要在 GameScene 上保留转发，或者同步修改探针。
