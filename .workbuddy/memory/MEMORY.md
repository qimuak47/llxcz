# 项目长期约定（llxcz / 老雷幸存者）

## 验证尺度（用户明确要求）
小改动只跑 `tsc --noEmit` + 一条最小靶向脚本（`.verify-*.ts` → esbuild cjs → node → 删）；跨场景/生命周期、渲染、产物可用性或用户要求时才扩大。不要全量回归，用户要快。

## 交付
`npm run pack`（tsc && vite build → `dist/老雷幸存者-<版本>-<时间戳>.html`）；版本号唯一来源 `src/version.ts`；产物单文件、双击可跑。

## 架构
- 场景间用事件总线；外部监听器（ScaleManager/window/别的场景 events）与自己 launch 的场景必须在 `shutdown` 清理。
- 派生数值（移速 / 回血 / 法术伤害 / 血条胶囊）只有一份来源，UI 只读不算。血条走 `ui/HpBar`，胶囊走 `ui/StatChip`。
- 逻辑时间一律用 `update(dt)` 的 dt，不用 `delayedCall` 链 + 固定步长（掉帧会让速度漂）。
- 持续对象（投射物 / 特效 / 池）收进数组，`create()` 清空、`shutdown` 销毁。
- 同一机制只允许一份实现；同一数值只允许一处定义，文案用模板字符串引用。

## 法术派发（第 0 步重构后）
- 唯一按 `spell.type` 分支处在 `SpellRuntime.planSpell()`；场景 `applySpellEffect` 只按 `kind` 落地，**不得按 id / type / 显示名分发**。
- 两场景差异进 `MAIN_SPELL_TUNING` / `ARENA_SPELL_TUNING`；机制缺失（竞技场没有实体墙）写在 ArenaScene 并标注「落地降级」。
- `SpellRuntime` / `SpellConstants` / `EnvoyTuning` / `MarkSystem` / `UpgradeTier` 必须 Phaser-free（Node 验证脚本要能直接 import）。
- `SpellTrigger = auto|onHit|onDamaged|onKill|passive`；新增触发类法术只需标对 trigger，不动场景。
- **改 `element` 会同时改三件事**：相克倍率、命中挂的五行印记、表现主色 —— 只改卡面就留偏差（引雷印曾标金行却不吃相克）。
- 显示品阶由 `maxStacks` 派生（`ui/UpgradeTier`），不许改 `rarity`（参与抽卡权重）。

## 陷阱清单（都踩过）
- `player-hit` 是复用事件（护盾恢复也会 emit，不带 amount）→ 受击响应必须判 `amount > 0`。
- 自损不走 `takeDamage`（会被护盾替付 + 触发反击循环）→ 走 `hpCost` + 独立事件 + 保底 1 血。
- 偏转：先结算伤害与附加状态再 `deflect()`（清 hitSet/ownerEnemy/敌方减益、重算 life、不 destroy）；先判能不能做再消费冷却。
- debuff 的「层」必须是独立实例数组、伤害相加（撕裂 5 / 燃烧 3）；燃烧纯函数在 `DebuffSystem`，清理走 `clearBurn()`。
- 场域 DoT 不挂印记；竞技场高频 DoT 走 `ArenaEnemy.tickDot`（`takeDamage` 有「每次至少 1 点」保底）。
- 印记只挂妖兽；反应伤害是独立乘区、不二次挂印；引爆 / 传导由场景消费。
- 地面场域按 tick 结算（不能生成时扫一次）；同一属性不要被补间和逐帧代码同时写。
- 无限召唤要有 `maxAlive` 上限；初始属性只有 `createInitialStats` 一处。
- `getSpellDamage` 没有「零伤害」返回值：不标 `damageMul` 会回退 ×1，面板会冒出非零伤害。

## 美术与配色
- 有轮廓的对象一律加墨线（底色 `#ded5c2`）；妖兽在 `EnemyArt.SKIN`，人形在 `EliteArt` / `EnvoyArt`，Canvas 工具统一 `Art2D`，一律不透明填充（`addInkOutline` 按 alpha>205 二值化）。
- 静态大图烘焙一次 + `setRotation`；`fillGradientStyle` 是 WebGL-only，烘焙用 `bakeCanvasTexture`。
- 预览按「可见内容包围盒」缩放（`CodexScene.artBox`）；带旋转附属层 = 独立纹理 + `xxxCodexTexture` 合成。
- 同屏多种敌人主色按 WCAG 相对亮度排阶梯（两两 Y 差 ≥ 12%）。
- 元素色单一来源 `ElementSystem.ELEMENT_COLORS`；专用表现色才另开常量（如青雷 `COLORS.JADE_LIGHTNING`）；配色不按 element 隐式判断（青玉飞剑用 `jadeBlade` 字段下发）。

## 进化机制（两批之后）
- 进化只改规则、不改 id：机制随 `WorldSpellEffect.evolved` 下发；常驻法术（deflect / thunderMark）没有 effect，场景读 `spell.evolved`。
- 「减伤/免伤」是否越界看它**付出了什么**，不看百分比：偏转初版免伤=加强版护盾，进化后多付两把飞剑才成立。免伤要**跳过 takeDamage**（0 折会给无敌帧、player-hit、闪屏）。
- 上限属于「玩家这局带的法术」，不属于状态：`addThunderMark(..., maxStacks)` 由施加点传，`MarkSystem` 不认识 SpellDef。
- 净化按**层**（撕裂/燃烧/锈蚀摊平成候选池，一次取一个），不能按状态整条清。
- `DamageOptions`（无视防御/五行减伤）是**攻击方**属性，放 `DefenseSystem` 当参数传；同属性吸收也要一起跳（否则飞刃给同属性神使回血）；末法魔化仍走 `pierceDesolation`。
- 玩家当「反射体」要有内置冷却（0.25s），否则一帧能弹好几次把反弹次数烧光。

## 行尾（脚本改写前先看这条）
CRLF：`GameScene`/`ArenaScene`/`SpellProjectile`/`UpgradeSystem`/`Player`/`CodexScene`/`ArenaPlayer`/`UIScene`/`colors` —— 只用 Edit 或 Python `newline=''`（`read_bytes/write_bytes` 最安全）。纯 LF：`SpellRuntime`/`SpellConstants`/`SwordSpirit`/`EnvoyTuning`。

## 伤害统计（2026-11-15 完成；方案与验收见 docs/老雷幸存者-伤害统计实现方案.md）
- **五类**互斥，之和 = 总伤害：普通攻击 / 五行法术 / 法宝 / 先天灵宝 / 其他·派生。
  雷链 2026-11-16 起并入 `other`（明细 key `chain` 仍单列）；总览从六行变五行。
- 「法宝伤害」只指能直接造成伤害的稀有特效（斩妖符、雷劫符、灭世雷劫、万剑游匣等），**不记录法宝 damageMul 加成贡献**。
- 「普通攻击」只指弹体直击 + 开火电弧；磁暴、磁场光环、雷链都不算。
- 口径取**实际造成的伤害**（过完相克/防御/减伤后，`min(amount, hpBefore)` 裁剪过量击杀）；秒杀按剩余 hp 折算，直伤与削上限按实际血量变化记。
- 按**发射通道**判类；来源随对象/回调携带（`Projectile`/`SpellProjectile.sourceTag`、场域、土墙、delayedCall），派生入口各自显式恢复 `spell`。
- **阶段 6（明细钻取，待施工）口径**：五行反应改判到 `other/reaction`（**不再算 `spell`**）；派生归父法术（溅射→杀伐之斧、漩涡追伤→火焰漩涡、反震→罡气反震、引雷引爆→引雷印、寒针追伤→定身寒针、寒潭附加→残影寒潭、飞剑→化镜为刃、土墙→厚土壁垒、聚引场/草根汲取/巨门化暗各归自身）；进化按 `SpellDef.id` 天然合并；DoT 合并为「持续伤害」一项；UI 是二层钻取不是手风琴。
- 阶段 6 数据层：明细槽位用 `Float64Array(96)`，`setTag` 返回 `TagSnapshot`（number 编码 tag+槽位），`recordRaw` 仍只做数组索引+浮点加；中毒 DoT（5 实体每帧）走 `registerDetail` 预注册槽位 + `setTagSlot`，禁止在高频路径做字符串 `Map` 查找。不变量从 1 条变 2 条：六类之和 = total，且**每类 = 该类明细之和**（未带 key 落 `unknown`）。
- 埋点唯一入口 `DamageStats.recordRaw`（实体 `hp -=` 前）；六类明细绘制唯一入口 `ui/DamageBreakdown`，局内与战后面板共用，不得各写一套。
- **明细钻取的 UI 入口唯一**：`ui/DamagePanelView` 管「总览 ↔ 明细」切页、几何遮罩滚动与监听清理；宿主（UIScene / GameOverScene）只负责建/关 `PanelFrame` 并在关闭时 `dispose()`。不要在场景里各写一套切页逻辑。
- 明细 key：法术用 `SpellDef.id`、法宝用 `Treasure.id`、灵宝用 `SpiritTreasureId`、派生用固定 key（`reaction`/`dot`/`storm`/`aura`/`shield_reflect`），兜底 `unknown`。**不要按显示名做 key**，改文案会把统计拆成两项。
- 生命周期：`GameScene.create()` reset + enable、`shutdown` disable；竞技场不接入；重开一局必须归零。
- 已知坑：`ScenePlugin.pause/resume` 排队到下一次 `SceneManager.update`，无头测试需 `scene.processQueue()`；静默战场要同时设 `attackSpeed=0` 与 `player.attackTimer=1e9`。

## 论星武会已归档（2026-11-15）
`archive/arena/{scenes,entities,systems}` 存 11 个 Arena 专属文件，不在 `src/`、不参与编译与打包；
`main.ts` 只注册 6 个主线场景，`MenuScene` 地图卡只保留「东南山脉」。共享层仍保留
`SaveSystem` 的 arena 字段、`SpellRuntime.ARENA_SPELL_TUNING`（无引用）与菜单武会战绩行，
以兼容旧存档并支持原样恢复。改这些共享模块前先看 `archive/arena` 里的对应实现。

## 坊市三种入口（v0.7.7 之后）
- 普通（金，25~60 秒随机）/ 红坊（`isSpecial`：灵宝 + 熔铸，30 秒）/ 蓝坊（`isBlue`：熔铸 + 法术升阶，180 秒、玩家 300 px 内、持续 60 秒）。
  **`isSpecial` 不合并成枚举**：红坊的 30 秒与一次性是它的语义，蓝坊与普通坊市同寿命。
- 蓝坊实体与箭头用 `COLORS.SHOP_BLUE`（宣纸底上浅蓝看不见），面板 accent 用 `COLORS.INFO`（深色底要亮蓝）。
- 升阶费唯一来源 `UpgradeSystem.spellUpgradeCost`（10×当前等级，仅 4→5 额外 +50）；`maxStacks` 唯一反查 `findSpellUpgrade`，`spellStackCap` 复用它。
- 升阶复用 `applyUpgrade`，但**必须同步 `takenUpgrades[upg.id]`**，否则普通坊市会把蓝坊升满的法术当「未满」再上架；**不要调 `player.onUpgrade()`**（那是境界突破的 +15 血 / +0.5 防 / +1 伤害 / +10 拾取）。
- 熔铸区只有一份：`GameScene.createMeltSection`（红坊 / 蓝坊共用）；翻页器只有一份：`ui/ShopPanel.createPager`。
- 层级坑：`UI_DEPTH.ANNOUNCE(150) > OVERLAY(100)`，世界提示还没淡出时开面板会压在标题上 —— 开面板前主动 killTweensOf + destroy。
- 既有局限：568×320 超矮横屏下坊市面板被屏高夹住、内容压到页脚（红坊同样），竖屏与 960×540 正常。

## 初始属性与回旋炎波（v0.7.8 之后）
- 初始值唯一来源 `UpgradeSystem.createInitialStats`：伤害 18 / 生命 275 / `defenseAdd: 1`。
  **初始防御走 `stats.defenseAdd`**（每帧 `applyTreasurePassiveStats` 写进 `defense.extraDefense`），
  不要改 `Player` 构造里的 `defense.defense = 2` —— 那是基础值，两个加起来才是结算值 3。
- 回旋炎波的土行余波在 `GameScene.bounceEarthBurst`：半径 150、比例 0.5 的唯一来源是
  `BOUNCE_SWORD.earthBurstRadius / earthBurstRatio`。**只在命中目标时**从四处弹体回调调用，
  撞墙 / 被玩家拍回不调用（墙角两帧一弹，墙也炸等于常驻 AoE）。**不乘相克**（与 `splashOverflow` 同口径），
  撞击点取 `p.x/p.y` 而不是被打目标的坐标（目标可能已被主伤害销毁）。
- 神使同属性吸收系数 `Envoy.ENVOY_ABSORB_HEAL_RATIO`（现 0.4）；图鉴文案读同一常量，改值即同步。

## 掉落与剑灵献祭（v0.7.8 之后）
- 人形敌人法宝掉落唯一来源 `TreasureSystem.TREASURE_DROP` + `rollTreasureGrade()`；
  图鉴文案走 `treasureDropText()`，**不要在图鉴里手写「人品法宝」**。
  弟子 15%/5%/80% 空手、执事 30%/5%/65% 空手、老祖 25%/70%/5%（必掉，唯一天品稳定来源）。
- 剑灵献祭**没有冷却**：`SwordSpiritGroup.tickEvolution(hpRatio, maxHp, heal) → number`（实际回血量），
  一次濒死烧一只、有几只烧几只；补回只靠施法周期（12s），不再有 `spiritRespawnDelay`。
  **必须先治疗再看 healed > 0 才消耗** —— 禁疗期间烧剑灵不回血是纯亏。
