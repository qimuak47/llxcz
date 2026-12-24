# minigame —— 微信小游戏产物目录（阶段一：最小可运行验证）

本目录是微信开发者工具导入的「小游戏项目根目录」，只放小游戏运行需要的文件。
入口 `game.js` 及拆分后的 `app.js`、`phaser.js` 都是**构建产物**（已 gitignore），不手改。
> 微信开发者工具对单个 JS 文件超过 **2000KB** 会提示「编译进程不处理」，因此业务 bundle 拆成多个文件，每个都低于上限。

## 文件

| 文件 | 说明 |
| --- | --- |
| `game.json` | 运行配置：锁定竖屏（`deviceOrientation: portrait`） |
| `project.config.json` | 项目配置：`compileType: game`、`appid`、关闭 ES6 转译（产物已按 es2017 构建） |
| `game.js` | 构建生成：`scripts/minigame/adapter.js`（薄适配层）+ `require('./app.js')` 启动器（约 23KB） |
| `app.js` | 构建生成：业务逻辑入口（CommonJS，约 740KB） |
| `phaser.js` | 构建生成：Phaser 引擎库（CommonJS，约 1.5MB） |
| `真机验收清单.md` | 真机逐项验收表 + 诊断报告说明 + 问题反馈模板 |
| `project.private.config.json` | 开发者工具自动生成的本机配置（已 gitignore） |

## 首次运行步骤

1. 在仓库根目录构建产物：

   ```bash
   npm run pack:minigame
   ```

   生成 `minigame/game.js`、`app.js`、`phaser.js`（同时产出中间目录 `dist-minigame/`，已 gitignore；构建脚本会校验每个 JS 文件小于 2000KB）。
   桌面 HTML 打包链路（`npm run pack` / `npm run release:web`）不受影响。

2. `minigame/project.config.json` 已配置小游戏 AppID（`wxa6e62e7540f1511b`）；如需换号，改 `appid` 或在导入时选择对应测试号。

3. 打开微信开发者工具 → 左侧「小游戏」→ 导入项目 → 目录选择本文件夹 `minigame/`
   → 后端服务选「不使用云服务」。

## 诊断埋点与真机验收

游戏启动后自动开启诊断埋点（仅小游戏环境；桌面端只记录不采样）。

> **真机远程调试必须先切换 Console 上下文**：Console 左上角默认是 `WAGame.js` 所在上下文，里面的 `GameGlobal / wx` 与游戏运行的不是同一个对象，会读到 `undefined`。切到游戏逻辑上下文（实测为 `sub_context_2`，不同会话可能编号不同，能读到 `__llxczDiag` 的那个）后执行：

```js
__llxczDiag.report()            // 打印完整中文诊断报告（渲染器/启动时间线/FPS/内存/安全区/触控/存储/错误）
GameGlobal.__llxczDiag.report() // 等价写法；也可用 wx.__llxczDiag.report()
__llxczDiag.summaryObject()     // 结构化对象，便于复制留档
```

> 前提：本地已执行 `npm run pack:minigame` 重新生成 `minigame/game.js`、`app.js`、`phaser.js`（旧产物里没有诊断埋点）。

自动日志（Console 中 `[diag]` 开头）：

- `[diag] ready ...` / `[diag] first-render ...` / `[diag] scene A -> B (+..ms)`：启动与场景切换节点
- 每约 5 秒一条 `[diag] t=..s scene=.. fps=当前/均/最低 worst=..ms jank50=.. memWarn=.. touch=.. save=..`
- `[diag] !! memory warning ...` / `[diag] !! wx.onError ...` / `[diag] !! storage ...`：异常即时报警

完整验收步骤、逐项判定标准与记录表见 [`真机验收清单.md`](./真机验收清单.md)。

## 阶段一快速自查

- [ ] 模拟器/真机启动，Console 无 `document/window is not defined` 一类红错
- [ ] `__llxczDiag.report()` 显示 `渲染器: WEBGL(2)`（不是静默退回 `CANVAS(1)`）
- [ ] 主菜单可显示、可点击进入战斗
- [ ] 战斗内触控移动 / 攻击可用（虚拟摇杆可见）
- [ ] 死亡进结算，退出重进后存档仍在（Storage 面板应有 `lao_lei_save_v1`）

## 已知边界（阶段一故意不做）

- 安全区：适配层未提供 `getComputedStyle`，`safeArea.ts` 走回退返回 0（诊断报告会记录 `wx.getWindowInfo().safeArea`，阶段二接布局）
- 字体：仍用现有字体栈，安卓端会回退；字体子集方案在阶段二处理
- 内存降级：`wx.onMemoryWarning` 已接入上报，`wx.triggerGC` / 降档尚未接入