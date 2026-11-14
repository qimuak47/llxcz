# 项目长期约定（llxcz / 老雷幸存者）

## 验证尺度（用户明确要求）
小改动只跑 `tsc --noEmit` + 一条最小靶向脚本（`.verify-*.ts` → esbuild cjs → node → 删掉）；只有跨场景/生命周期改动、渲染管线、产物可用性、或用户明确要求才扩大验证。不要全量回归。用户要快速结果，有问题他自己会试出来反馈。

## 交付
出包统一 `npm run pack`（tsc && vite build → `dist/老雷幸存者-<版本>-<时间戳>.html`）。版本号唯一来源 `src/version.ts` 的 `GAME_VERSION`。产物要求单文件、双击可跑（singlefile + removeViteModuleLoader）。

## 架构
- 场景间用事件总线，不直接 mutate 对方状态；场景持有的外部监听器（ScaleManager / window / 别的场景 events）与自己 launch 的场景必须在 `shutdown` 清理。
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
- 偏转：先结算伤害与附加状态、再 `deflect()`；deflect 要清 `hitSet` / `ownerEnemy` / 敌方减益并重算 life，且不 destroy。先 `canDeflect()` 判断能不能做，再消费冷却。
- debuff 的「层」必须是独立实例数组、伤害相加（撕裂 5 / 燃烧 3）；燃烧纯函数在 `DebuffSystem`，清理走 `clearBurn()`。
- 场域 DoT 不挂印记；竞技场高频 DoT 走 `ArenaEnemy.tickDot`（`takeDamage` 有「每次至少 1 点」保底）。
- 印记只挂妖兽；反应伤害是独立乘区、不二次挂印；引爆 / 传导由场景消费。
- 地面场域按 tick 结算（不能生成时扫一次）；同一属性不要被补间和逐帧代码同时写。
- 自定义实体方法名避开 Phaser 基类（`setBounce` → `setBouncing`）。
- 无限召唤必须有上限（`maxAlive`）；初始属性只有 `createInitialStats` 一处（竞技场派生）。
- `getSpellDamage` 没有「零伤害」返回值：不标 `damageMul` 会回退 ×1，面板会冒出非零伤害。

## 美术与配色
- 有轮廓的对象一律加墨线（底色 `#ded5c2`，浅色主体不加会融）；妖兽美术在 `EnemyArt.SKIN` + `drawEnemyArt`，人形在 `EliteArt` / `EnvoyArt`，Canvas 工具统一放 `Art2D`。
- 用不透明填充（`addInkOutline` 按 alpha>205 二值化剪影）。
- 静态大图烘焙一次 + `setRotation`；`fillGradientStyle` 是 WebGL-only，烘焙用 `bakeCanvasTexture`。
- 预览按「可见内容包围盒」缩放（`CodexScene.artBox`）；带旋转附属层 = 独立纹理 + `xxxCodexTexture` 合成。
- 同屏多种敌人主色按 WCAG 相对亮度排阶梯（两两 Y 差 ≥ 12%）。
- 元素色单一来源 `ElementSystem.ELEMENT_COLORS`；专用表现色才另开常量（如青雷 `COLORS.JADE_LIGHTNING`）。
- 表现层的配色不要按 element 隐式判断（如青玉飞剑用 `jadeBlade` 字段下发）。

## 行尾（脚本改写前先看这条）
CRLF 文件：`GameScene` / `ArenaScene` / `SpellProjectile` / `UpgradeSystem` / `Player` / `CodexScene` / `ArenaPlayer` / `UIScene` / `colors` —— 只能用 Edit，或 Python `newline=''`（`read_bytes/write_bytes` 最安全，完全不动行尾）。纯 LF：`SpellRuntime` / `SpellConstants` / `SwordSpirit` / `EnvoyTuning`。
