# 项目长期约定（llxcz / 老雷幸存者）

## 验证尺度（重要，用户明确要求）

**按改动大小匹配验证力度，不要每次都跑全流程 / 全量回归。**

- 小改动（改文案、调数值、改布局常量、单点样式、明确的局部修复）：**只做针对性检查** —— `tsc --noEmit` 通过 + 必要时一段最小脚本验证「改的那一处」即可。**不要**跑全流程、多场景回归、长跑、监听器计数等重验证。
- 只有涉及以下情况才值得扩大验证：跨场景/跨模块的生命周期改动、渲染管线或性能改动、打包产物本身的可用性、用户明确要求回归。
- 不要为了「稳妥」而重复已经验证过的路径。之前全流程 + 全量回归动辄跑十几分钟，用户认为是浪费时间。
- 用户偏好：**快速给出结果**，有问题他会自己试出来再反馈。

## 交付约定

- 出包统一用 **`npm run pack`**：会先 `tsc && vite build`，再把 `dist/index.html` 复制为带时间戳的产物 `老雷幸存者-<版本号>-<时间戳>.html`。
- 版本号单一来源：`src/version.ts` 的 `GAME_VERSION`（主菜单展示与打包命名共用）。改版本只改这一处。
- 单文件产物要求：可直接双击运行（`vite-plugin-singlefile` + `removeViteModuleLoader`），零外部请求。

## 架构约定

- 相邻场景之间用**事件总线**通信，不直接 mutate 对方状态。
- 玩家派生数值（移速、生命回复、法术伤害等）由 `Player` / 共享函数提供**单一事实来源**，UI 只读不算，避免显示值与实际生效值漂移。
- 场景持有的外部监听器（全局 `ScaleManager` / `window` / `visualViewport` / 其他场景的 `events`）以及由本场景 `launch` 起的场景，**必须在 `shutdown` 时显式清理/停止**。
- **游戏逻辑的时间推进一律用 `update(dt)` 的 dt，不要用 `delayedCall` 链 + 固定步长**：定时器在掉帧时每帧只跑一次，「每秒步数」会随帧率下降，速度跟着漂；若超时又按真实时间算，两者就会脱钩（火行符箓 2 秒只飞 73px 在半空炸开，就是这条）。
- **持续性对象（投射物 / 特效 / 池）要收进数组，在 `create()` 清空、`shutdown` 销毁**：Phaser 重开一局是复用同一个场景实例，数组不清就会拿着已销毁对象（飘字池 → `drawImage of null`）。
- **`fillGradientStyle` 是 WebGL-only，不能用于 `bakeArt*`/`generateTexture` 烘焙**：烘焙走 Canvas 渲染器，渐变那一笔会完全丢失（曾导致 2880×1620 战场底色整体透明）。需要渐变/径向光晕的**静态**纹理，用 `bakeCanvasTexture`（Canvas2D + `textures.createCanvas` + `refresh()`）。
- 角色 / 妖兽这类**有轮廓的对象**，一律要有一条墨线（`addInkOutline` 或绘制时描边）：底色是宣纸 `#ded5c2`，任何浅色主体（妖兔 `#e0e0e0`）不加墨线就和背景融掉。
- 场景级「贴地」表现（影子、磁场环、元素光环）必须按**脚底偏移**定位，不要用精灵中心：主角纹理 64 高、脚底在 y=52，`PLAYER_FOOT_OFFSET = 20`。

## HUD 与美术资产的单一事实来源

- **血条 / 信息胶囊只有一份配方**：`src/ui/HpBar.ts`（`paintHpBarFrame` / `paintHpBarFill` / `hpBarFillWidth` / `hpFillColor`）与 `src/ui/StatChip.ts`（`createStatChip`）。主线 `UIScene` 与 `ArenaScene` 都调这两个，**不要在任何场景里另画一套 `fillRect` 血条**。
- **妖兽美术集中在 `src/entities/EnemyArt.ts`**，`SKIN` 是主色唯一来源；`Enemy.ts` 只管行为。加新妖兽 = 在 `SKIN` 加色板 + 在 `drawEnemyArt` 的 `switch` 加一支。
- 妖兽美术必须**不透明填充**：`addInkOutline` 按 `alpha > 205` 二值化剪影，alpha < 0.8 的部件会被排除在墨线外。要「半透明感」就叠两层不透明色。
- **同屏多种敌人的主色要按 WCAG 相对亮度排阶梯**（两两 Y 差 ≥ 12%），不能凭眼睛估 —— 石蟒 `#4e8f4a` 与灵狼 `#6b7c8a` 的 0-255 灰度值看着差一截，相对亮度只差 10.9%。
- **布局断言用逻辑矩形，不要用 `GameObject.getBounds()`**：Graphics 没有尺寸，`getBounds()` 恒返回 `0×0`，会给出假阳性。紧凑布局（竖屏顶栏）的列宽写死常量，不要用 `Text.width` 反算（切字号后会漂几像素）。
- **静态大图（太极、背景、月晕）烘焙一次 + `setRotation`**，不要每帧 `clear()` 重画 `arc`；径向渐变上不要叠等距细圆（会出现可见色阶环）。
- **任何「深底时代」的配色结论都不能直接套到宣纸底上**：UI 小字一律「暖墨字 + 米色描边」（描边用米色 `#efe8d8` 而不是白色，避免压在阴影上出现塑料白边），不要靠提亮来提升对比。判断依据是当前底色 `#ded5c2`（Y≈0.67）的 WCAG 对比，不是记忆里的色号。
- **预览/缩略图要按「可见内容包围盒」缩放，不是按纹理尺寸**：妖兽纹理为了放耳朵翅膀留了 60% 透明边，按纹理缩放主体只占框内 40%。参考 `CodexScene.artBox()`（读一次 alpha 通道、缓存）。
- **面板里展示的玩法数据（出没阶段 / 掉落 / 成长倍率）必须从玩法代码取或反查常量表**，不要在文案里另写一份，改数值时不会同步。图鉴的 `spawn` / `drop` 就是对应 `GameScene.spawnEnemy` 与三处死亡回调。
- **精英人形（弟子 / 老祖）美术集中在 `src/entities/EliteArt.ts`**，与 `EnemyArt` 同规矩：Canvas2D 绘制 + `addInkOutline` + 不透明填充 + 五行只落在腰带/袖口/脚下光环。加新的人形单位 = 在 EliteArt 加一个 draw 函数 + 一个 `xxxPreviewTexture` 导出（局内与图鉴共用同一份缓存）。
- **小尺寸人形不要用"帽子"**：28~40px 下宽梯形冠会和头发糊成两层黑、读成"顶着个黑碗"；抹额 + 圆发髻 + 金簪在剪影上多一个凸点，更容易认成道士。
- **不用每帧重绘 Graphics 的实体**：拆「本体 Image + 附属 Image（旋转/位移）+ 变化时才重画的血条」三件套，参考 `Ancestor.syncArt` / `Envoy.syncArt`。
- **人形美术的 Canvas 工具统一放在 `src/entities/Art2D.ts`**（`hexOf` / `rgba` / `fillPoly` / `inkPoly` / `line` / `groundAura` / `ngon`）。`EliteArt`、`EnvoyArt` 都从它 import，不要在各自文件里再抄一份 —— 同一条墨线抄成三种宽度，风格就散了。
- **神使美术在 `src/entities/EnvoyArt.ts`**：法相轮是**独立纹理**（要 `setRotation`），本体单独一张；图鉴要静态形象时用 `envoyCodexTexture` 把两者合成（轮子缩 0.85，否则包围盒被轮子撑满）。任何「带旋转附属层」的角色都按这个模式处理。


## 法术系统的单一派发层（第 0 步审计后）

- **法术的「打什么 / 打多远 / 打几次」只在 `src/systems/SpellRuntime.ts` 的 `planSpell()` 里决定一次**，主线 `Player` 与竞技场 `ArenaPlayer` 都只是调它；场景侧只保留 `applySpellEffect(effect)` 按 `effect.kind` 变成画面。**任何场景都不得再按 `spell.id` 或 `spell.type` 分发**（这是「新增法术 = 复制一份敌人遍历」的病根）。
- **两个场景的差异一律写进 `MAIN_SPELL_TUNING` / `ARENA_SPELL_TUNING`**（弹速、漩涡 DPS 比、锥形半角、护盾是否吃法宝加成…），不要在新场景里写第 N 处 `if (scene === arena)`。竞技场确实少一个机制（墙不再是实体、标记发黑刀）时，那部分留在 `ArenaScene.applySpellEffect` 的落地降级里，并在文档标注「落地降级」而非「参数差异」。
- **触发源是 `SpellTrigger = auto | onHit | onDamaged | onKill`**（定义在 `UpgradeSystem.ts`，`SpellRuntime` 转出，`SpellDef.trigger` 直接引用）。非 auto 的触发走 `notifySpellTrigger(source, origin)`，自带 `triggerDepth` 深度守卫（防 onKill→击杀→onKill 递归）与 `getTriggerCooldown() = clamp(interval*0.5, 0.2, 1.5)` 内置冷却。加新触发类法术只需给 `SpellDef.trigger` 标对值，不用动场景。
- **`aoe` 类法术的附加状态由元素决定**（水=减速+锈蚀、火=击退），不按 id 特判；要新的附加语义就加 `WorldSpellEffect` 的 kind 或扩元素表，别在 case 里插 `if (spell.id === ...)`。
- **`SpellRuntime` 必须能在纯 Node 下被 import**（不引 Phaser）：需要的常量放 `src/systems/SpellConstants.ts`，不要从 `entities/` 反向 import —— 否则验证脚本会被 Phaser 拖进依赖图跑不起来。

## 法术的触发源与「复用事件」陷阱

- **`SpellTrigger` 有五值**：`auto / onHit / onDamaged / onKill / passive`。`passive` 表示「不施法、只在引擎的某个时机被查询」（如化刃为盾改写弹体命中结果），`planSpell` 对它返回空的 `self`/`world`，计时器也不碰它。
- **`player-hit` 是复用事件**：土行护盾恢复也会 emit 它（只为走一次闪烁），**不带 `amount`**。任何「受击响应」都必须判 `amount > 0`，否则「回盾」会凭空触发反击。
- **自损类效果不能走 `takeDamage`**：会被土行护盾吸收（护盾替法术付代价 → 消耗类法术彻底失去意义），还会 emit `player-hit` 从而触发受击反击，形成「烧血换反击」的自我循环。走 `applySelfSpellEffect('hpCost')` + 单独的 `player-hp-cost` 事件，并保底留 1 点血。
- **改弹体归属时要一次做全**：翻 `fromEnemy` 必须同时清 `hitSet`（否则飞回去一个都打不中）、`ownerEnemy`（否则还判定命中玩家）、敌方减益标记（`applyPoisonOnHit` 等是「命中玩家时挂什么」），并重算 `life`。判定圈重建（`setHitRadius`）会重置速度，所以先设半径再写速度。
- **先判定「能不能做」再消费冷却**：例如偏转前先 `canDeflect()`，否则石柱/火球这种不可偏转的弹体会白白吃掉一次机会。

## 命中印记系统（第二期之后）

- **`src/systems/MarkSystem.ts` 是五行反应与引雷印的唯一规则来源**，纯函数、不引 Phaser。`Enemy` / `ArenaEnemy` 各持有一个 `MarkState`，在 `update(dt)` 里 `tickMarks`；**印记的叠加 / 消耗 / 冷却一律走这里**，场景不得另写一套。
- **施加点只有一处**：主线 `GameScene.applyHitMarks`（由 `onEnemyHit` 调用）、竞技场 `ArenaScene.applyHitMarks`。为此 `onEnemyHit` 的第 4 个参数是 `element` —— **只有显式标注攻击五行的命中才挂印记**，雷劫 / 法宝百分比特效这类「无属性」伤害不参与，否则它们会免费帮玩家凑五行组合。
- **反应伤害是独立乘区**：直接 `damageMul × stats.damage`，**不乘 `elementMultiplier`**。再乘一次相克会让「水打火 ×2.0」叠反应倍率后失控。
- **反应不二次挂印记**：结算走 `takeDamage` + **不带 element** 的 `onEnemyHit`。否则一次命中能连锁出新的反应，炸满屏。
- **印记只挂妖兽（含精英）**。人形单位（弟子 / 神使 / 老祖 / 神之手）不参与五行反应 —— 这是设计边界：否则「打谁都能凑五行」，构筑决策就消失了。
- **引爆 / 传导由场景消费，不由实体结算**：引爆要作用于其他敌人，实体不该知道场上还有谁。实体只把到期层数写进 `thunderPopPending`。传导目标**排除已挂印的敌人**，保证链条收敛（否则 A→B→A 无限来回）。
- **`SpellDef.interval` 不要给「倒计时由常量管」的 passive 法术设置**：叠加逻辑会 ×0.85 改小它，导致面板与实际的倒计时脱钩（引雷印就是这样）。这类参数放 `MARK_TUNING`。
- **竞技场的 `ArenaEnemy.takeDamage` 有「每次至少 1 点」保底**：任何按帧结算的 DoT 都不能走它，否则变成每秒 60 点起步、比直伤还猛。走 `tickDot`（直接扣 hp、不吃防御）。
- **`GameScene.ts` 是 CRLF**：用脚本批量改写时若 `join('\n')` 会把整文件转成 LF，`git diff` 会把全文件算作改动。改完必须 `replace(/\n/g,'\r\n')` 转回去再提交。

## 数值调整与文案的同步规矩（第九轮之后）

- **同一个数值只允许有一个定义处**：绿日光阴的固定移速放在 `TreasureSystem.GREEN_TIME_FIXED_SPEED`，法宝 `desc` 用模板字符串引用它 —— 文案与玩法值不许各写一份。原先 `GameScene` 与 `ArenaScene` 各写 300，就是「改一处漏一处」。
- **偏转类效果与伤害的结算顺序**：`deflect()` 会清空敌方弹体的减益标记（那些字段的语义是「命中玩家时挂什么」），所以必须**先结算伤害与附加状态、再偏转**。反过来的话，这一发的燃烧/中毒/禁疗会全部丢失。偏转成功时不能 `destroy()` 弹体。
- **「免疫伤害的偏转」等于加强版护盾**：只要偏转附带免伤，这个法术就同时是减伤与输出，「结算动词被替换」的设计意图就不成立了。这类机制一律「伤害照吃、只改弹体归属」。
- 改 `ENEMY_DEFS` / `GOD_HAND_STATS` 这类常量表后，图鉴（`CodexScene`）会自动跟随，**不要再去改图鉴文案**；要检查的是有没有第二份硬编码散落在场景里。

## 持续实体与脚本改写的坑（第十轮之后）

- **玩家的可叠加 debuff 只能有一个施加入口**：锈蚀是 `Player.applyRust(stacks)`，常量在 `DebuffSystem.RUST_DEBUFF`。新增施加方（玄水蟹钳击就是第二个）时不要复制「记录基准防御」那段 —— 复制后它与 `clearRust` 的复位口径迟早对不上。
- **自定义实体方法名要先避开 Phaser 基类的同名 API**：`setBounce` 是 `Sprite` 的弹力系数，直接覆盖会被 TS 报类型不兼容。回旋飞剑的入口叫 `setBouncing`。
- **「同一发弹体多次命中」不能复用 `hitSet`**（永久去重）。用按目标计时的 `rehitTimers`，并且只在 `bouncesLeft > 0` 时走这条路径，反弹耗尽后回落到普通穿透规则 —— 这样默认值 0 时对既有法术零影响。
- **地面场域必须按 tick 结算，不能生成时扫一次**：后来走进来的敌人踩不到、走出去的解不掉。`FrostPatch` 每 0.2 s 结算一次，减速时长取 tick 的 1.2 倍（否则 5 Hz 结算会读出「一顿一顿」）。
- **同一属性不要被补间和逐帧代码同时写**：`PullField` 的 alpha 只由 `update()` 按 `age/life` 算，补间只管缩放。两者都写时，`update()` 第一帧就把淡入覆盖掉了。
- **`WorldSpellEffect` 的每种 kind 都必须带 `element`**：`ArenaScene.applySpellEffect` 顶部就解构它，末尾还要统一画施法光效。例外是 `frostPatch`（每秒 4 块，叠光效会糊）—— 那里显式跳过 `drawCastFx`。
- **Python 文本模式改写会把 CRLF 静默转成 LF**：`GameScene.ts` / `ArenaScene.ts` / `SpellProjectile.ts` / `UpgradeSystem.ts` / `Player.ts` / `CodexScene.ts` 都是 CRLF，**这些文件只能用 Edit 工具改**；确需脚本时读写都要 `newline=''` 且写回前把 `\n` 转 `\r\n`，改完 `git diff --stat` 复核行数。二进制 `read_bytes()/write_bytes()` 替换则完全不动行尾，是全库改名/精确数值块替换的首选。

## 文案 / 面板 / 实际结算的一致性（第十一轮之后）

- **`getSpellDamage` 没有「零伤害」这个返回值**：default 是 `stats.damage × (damageMul ?? 1)`，任何没标 `damageMul` 的法术都会让属性面板显示一个非零伤害（聚引场就是这样：desc 写零伤害、面板显示 20）。想做零伤害法术必须给它明确语义，不能靠 desc 一句话。
- **`damageMul` 在持续场域里是「每秒系数」**（`drain` / `pullField` 同口径），不是单次命中伤害；场域按 `damageTick` 结算，每 tick 金额 = `dps × tick`。
- **场域 DoT 一律不挂五行印记**：不调 `onEnemyHit`、不带 element 走反应，只用 `takeDamage` / `tickDot` + 击杀回调。高频 tick 挂印记等于让玩家白嫖满屏反应（与「反应不二次挂印记」同一条边界）。
- **竞技场高频 DoT 走公开的 `ArenaEnemy.tickDot`**，绕开 `takeDamage` 的「每次至少 1 点」保底；死亡由 `resolveDeaths` 统一结算。
- **BOSS / 神使白送升级的标准三件套**：`applyUpgrade` + `takenUpgrades[id]++` + `player.onUpgrade()`；随机复用 `rollUpgrades(taken, 1)`（自带 `maxStacks` 过滤与稀有度权重），不要另写一份随机。
- **给法术改名时全库替换**（卡面 / 卡池 / 飘字 / 注释 / 两份文档），但 id 与 type 保持不变 —— 事件名、存档、场景分支都不依赖显示名。

## 叠层 debuff 与召唤物（v0.7.3 之后）

- **debuff 的「层」必须是独立实例**：只存一个 `dps + 剩余时间` 再写 `max()`，语义就变成「取最强」，多来源必然互相覆盖（小火被大火吃掉、短控被长控顶掉）。叠层要存数组，逐层推进、逐层移除，伤害**相加**。撕裂（`DebuffSystem` 的 tear 实例数组，上限 5）与燃烧（`BurnStack` 纯函数，上限 3）都是这个模型。
- **燃烧的结算逻辑放在 `DebuffSystem` 的纯函数里**（`addBurnStack` / `tickBurnStacks` / `burnTotalDps` / `burnLongestRemaining`），`Player` 只持数组。`burnDps` / `burnTimer` 是**派生 getter**，任何清理走 `clearBurn()` —— 不要再出现 `player.burnTimer = 0` 这种只清一半的写法。
- **神使的数值表与调参常量一律放 `src/systems/EnvoyTuning.ts`（不引 Phaser）**，`Envoy.ts` re-export（`ENVOY_CONFIGS` / `ENVOY_DEFENSE` / `ENVOY_FIRE_COUNTER` / `ENVOY_WATER_SUMMON` / `ENVOY_FLAME_SPEED` 都在那里）：与 `SpellConstants` 同一条规矩 —— 验证脚本要能直接读到数值，不该在 Phaser 依赖的模块里正则源码。
- **受击响应统一挂在 `takeDamage` 里**（火行反击 / 水行召龙）：只有单一入口才能保证「DoT 也算受伤」且不漏伤害路径。
- **「复用普通攻击的函数」只在两者形态相同时成立**：火行反击最初复用 `fireAttack('flame')`（7 发扇形），改成「单发大火焰弹」后就必须拆成独立事件 `envoy-fire-counter` —— 此时该共用的是**数值来源**（`ENVOY_FLAME_SPEED`、`this.damage`），不是函数。别把「不要复制参数」这条理解成「永远调同一个函数」。
- **初始属性只有 `createInitialStats` 一处**：竞技场 `ArenaCharacters.baseStats` 用 `...createInitialStats()` 派生，只 override 角色身份值（槽位 / 防御 / 移速）。主线与竞技场不再各写一份 `moveSpeed` / `hpRegen`。
- **无限召唤必须有上限**：冷却只能节流，「持续挨打」会让召唤物线性堆积。`ENVOY_WATER_SUMMON.maxAlive = 6` 就是这条护栏。
- **`GameScene.woodDragons` 是正式字段**（不再是 `(this as any).woodDragons`）：木行游龙与水行蛟龙共用，范围法术 / 索敌 / 雷劫都读它。新增龙形变体只改 `variant`，不要在场景里按名字分支。
- **视觉特征随五行走的实体要参数化配色**：`WoodDragon` 用 `DRAGON_PALETTES[variant]` 一次定义全部取色，`dragonPreviewTexture(scene, variant)` 让图鉴与局内共用同一份烘焙。
- **「显示层品阶」必须是派生值，不许改 `rarity`**：`rarity` 参与 `rollUpgrades` 权重，为配色去动它会让掉落率跟着漂。四阶（上限 4）/ 八阶（上限 8）这类分档一律由 `maxStacks` 派生，放在 Phaser-free 的 `src/ui/UpgradeTier.ts`（`stackTierLabel` / `rarityColor` / `rarityLabel` / `stackText`），`UpgradeCard` 只负责画。要显示等级就带上限（`Lv.x/上限`、`已修习 x / 上限 次`），上限通过 `UpgradeSystem.spellStackCap(spellId)` 反查 `Upgrade.maxStacks`，不在 UI 里另写一张表。
