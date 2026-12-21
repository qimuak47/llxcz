# minigame —— 微信小游戏产物目录（阶段一：最小可运行验证）

本目录是微信开发者工具导入的「小游戏项目根目录」，只放小游戏运行需要的文件。
入口 `game.js` 是**构建产物**（已 gitignore），不手改。

## 文件

| 文件 | 说明 |
| --- | --- |
| `game.json` | 运行配置：锁定竖屏（`deviceOrientation: portrait`，也是官方默认值；不写即竖屏） |
| `project.config.json` | 项目配置：`compileType: game`、`appid`、关闭 ES6 转译（产物已按 es2017 构建） |
| `game.js` | 构建生成：`scripts/minigame/adapter.js`（薄适配层）+ 现有业务 bundle |
| `project.private.config.json` | 开发者工具自动生成的本机配置（已 gitignore） |

## 首次运行步骤

1. 在仓库根目录构建产物：

   ```bash
   npm run pack:minigame
   ```

   生成 `minigame/game.js`（同时产出中间目录 `dist-minigame/`，已 gitignore）。
   桌面 HTML 打包链路（`npm run pack` / `npm run release:web`）不受影响。

2. 把 `minigame/project.config.json` 里的 `"appid": "touristappid"` 换成你的小游戏测试号 AppID
   （也可以在开发者工具导入时直接选择测试号）。

3. 打开微信开发者工具 → 左侧「小游戏」→ 导入项目 → 目录选择本文件夹 `minigame/`
   → 后端服务选「不使用云服务」。

## 阶段一验收清单

- [ ] 模拟器横屏启动，Console 无 `document/window is not defined` 一类红错
- [ ] Console 确认渲染器走的是 WebGL（`PhaserGame.renderer.type === 2`），不是静默退回 Canvas
- [ ] 主菜单可显示、可点击进入战斗
- [ ] 战斗内触控移动 / 攻击可用（虚拟摇杆可见）
- [ ] 死亡进结算，退出重进后存档仍在（Storage 面板应有 `lao_lei_save_v1`）

## 已知边界（阶段一故意不做）

- 安全区：适配层未提供 `getComputedStyle`，`safeArea.ts` 走回退返回 0（阶段二接 `wx.getWindowInfo().safeArea`，注意竖屏坐标系换算）
- 字体：仍用现有字体栈，安卓端会回退；字体子集方案在阶段二处理
- 内存告警 / 降级：`wx.onMemoryWarning`、`wx.triggerGC` 尚未接入