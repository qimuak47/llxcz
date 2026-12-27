/**
 * 入口文件 - Phaser 游戏配置
 * 游戏视口 960×540（横屏），世界地图 2880×1620（9倍），相机跟随玩家
 * 移动端竖屏时自动适配
 */
import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { CinematicMenuScene } from './scenes/CinematicMenuScene';
import { GameScene } from './scenes/GameScene';
import { UIScene } from './scenes/UIScene';
import { GameOverScene } from './scenes/GameOverScene';
import { CodexScene } from './scenes/CodexScene';
import { GuideScene } from './scenes/GuideScene';
import { RENDER_SCALE } from './utils/render';
import { diagnostics } from './systems/Diagnostics';
import { loadEmbeddedSerifFont } from './ui/EmbeddedFont';

declare const GameGlobal: unknown;
declare const wx: unknown;

/**
 * 读取全局对象上的属性：小游戏优先 GameGlobal（游戏运行时与 Console 的全局对象），
 * 其次 globalThis / window（旧 JSC 上 globalThis 可能不存在，逐层兜底）。
 */
function readHostGlobal(key: string): unknown {
  const hosts: unknown[] = [];
  try { if (typeof GameGlobal !== 'undefined' && GameGlobal) hosts.push(GameGlobal); } catch { /* ignore */ }
  try { if (typeof globalThis !== 'undefined' && globalThis) hosts.push(globalThis); } catch { /* ignore */ }
  try { if (typeof window !== 'undefined' && window) hosts.push(window); } catch { /* ignore */ }
  for (const host of hosts) {
    try {
      const v = (host as Record<string, unknown>)[key];
      if (v !== undefined) return v;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

/** 把调试对象挂到所有可能的全局宿主（GameGlobal / globalThis / window），真机 Console 里才一定能读到 */
function exposeDebugGlobal(key: string, value: unknown): void {
  const hosts: unknown[] = [];
  try { if (typeof GameGlobal !== 'undefined' && GameGlobal) hosts.push(GameGlobal); } catch { /* ignore */ }
  try { if (typeof globalThis !== 'undefined' && globalThis) hosts.push(globalThis); } catch { /* ignore */ }
  try { if (typeof window !== 'undefined' && window) hosts.push(window); } catch { /* ignore */ }
  // 真机远程调试 Console 的 wx 与运行期同一个对象；GameGlobal 在不同调试上下文可能不是同一个，额外挂一份
  try { if (typeof wx !== 'undefined' && wx) hosts.push(wx); } catch { /* ignore */ }
  for (const host of hosts) {
    try {
      (host as Record<string, unknown>)[key] = value;
    } catch {
      /* 某些宿主对象只读，跳过 */
    }
  }
}

/** 视口尺寸（横屏基准；主线地图常量在 GameScene 内） */
export const VIEW_W = 960;
export const VIEW_H = 540;

/** 窗口的 CSS 尺寸（= 设计像素尺寸，游戏内坐标都以它为准） */
const cssW = () => Math.max(1, Math.round(window.innerWidth));
const cssH = () => Math.max(1, Math.round(window.innerHeight));

/**
 * 文本贴图按 RENDER_SCALE 倍分辨率栅格化。
 *
 * 字号只有 167 处字面量，逐一改不现实；这里挂在 `updateText` 上统一注入，
 * 等价于给每个 Text 调一次 `setResolution(S)`：贴图变成 S 倍像素，
 * 显示尺寸不变（Phaser 用 frame.source.resolution 归一），因此文字变清晰而不是变大。
 */
function installTextResolution(): void {
  if (RENDER_SCALE === 1) return;
  const proto = Phaser.GameObjects.Text.prototype;
  const original = proto.updateText;
  proto.updateText = function (this: Phaser.GameObjects.Text) {
    if (this.style.resolution !== RENDER_SCALE) {
      this.style.resolution = RENDER_SCALE;
    }
    return original.call(this);
  };
}
installTextResolution();

/**
 * 微信小游戏薄适配层（scripts/minigame/adapter.js）在业务 bundle 之前创建的上屏主画布。
 * 桌面浏览器下为 undefined，入口走原来的 AUTO + parent 路径。
 */
const wxMainCanvas = readHostGlobal('__wxMainCanvas') as HTMLCanvasElement | undefined;

/**
 * 渲染器与画布来源。
 * - 桌面：Phaser.AUTO + parent，由 Phaser 自己建 canvas 并探测 WebGL；
 * - 小游戏：必须显式注入主画布并显式指定渲染器（Phaser 3.90 规定 config.canvas 与 AUTO 同用会抛
 *   「Must set explicit renderType in custom environment」）；拿不到 WebGL 上下文时退回 Canvas 2D。
 */
function buildRendererConfig(): Pick<Phaser.Types.Core.GameConfig, 'type' | 'parent' | 'canvas' | 'context'> {
  if (!wxMainCanvas) {
    return { type: Phaser.AUTO, parent: 'game-container' };
  }
  try {
    const gl = wxMainCanvas.getContext('webgl', {
      alpha: false,
      depth: true,
      stencil: true,
      antialias: true,
      premultipliedAlpha: true,
      preserveDrawingBuffer: false,
    });
    if (gl) {
      // Phaser 类型声明把 context 窄写成 CanvasRenderingContext2D，运行时 WebGLRenderer 直接用它当 gl
      return { type: Phaser.WEBGL, canvas: wxMainCanvas, context: gl as unknown as CanvasRenderingContext2D };
    }
  } catch {
    /* 拿不到 WebGL 就退回 Canvas 2D */
  }
  return { type: Phaser.CANVAS, canvas: wxMainCanvas };
}

const config: Phaser.Types.Core.GameConfig = {
  ...buildRendererConfig(),
  width: VIEW_W,
  height: VIEW_H,
  backgroundColor: '#0a0e1a',
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 },
      debug: false,
    },
  },
  scale: {
    // NONE + 手动尺寸：画布后备缓冲 = CSS × RENDER_SCALE，CSS 尺寸仍是 CSS。
    // RESIZE 模式会把画布强行设成 CSS 像素，等于放弃超采样。
    mode: Phaser.Scale.NONE,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: Math.round(cssW() * RENDER_SCALE),
    height: Math.round(cssH() * RENDER_SCALE),
    zoom: 1 / RENDER_SCALE,
  },
  input: {
    activePointers: 3,
  },
  render: {
    antialias: true,
    pixelArt: false,
  },
  scene: [
    BootScene, CinematicMenuScene, CodexScene, GuideScene,
    GameScene, UIScene, GameOverScene,
  ],
};

let game: Phaser.Game;

function startGame(): void {
  game = new Phaser.Game(config);

  // 暴露 game 与诊断实例到全局，供测试与真机 Console 使用：
  //   PhaserGame.renderer.type（2=WebGL，1=Canvas）、__llxczDiag.report()
  // 小游戏里 GameGlobal / globalThis / window / wx 可能不是同一个对象，逐个宿主都挂；
  // 先暴露再 attach，避免 attach 在真机环境抛错时连调试句柄都不存在
  exposeDebugGlobal('PhaserGame', game);
  exposeDebugGlobal('__llxczDiag', diagnostics);

  // 真机诊断埋点：渲染器 / 启动时间线 / 帧率 / 内存告警 / 触控 / 存储 / 错误
  try {
    diagnostics.attach(game);
  } catch (err) {
    console.error('[diag] attach failed:', err);
  }

  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));
}

/** 窗口尺寸变化：重设画布缓冲与 CSS 尺寸（NONE 模式不会自动跟随父容器） */
function handleResize(): void {
  const w = Math.round(cssW() * RENDER_SCALE);
  const h = Math.round(cssH() * RENDER_SCALE);
  if (game.scale.width !== w || game.scale.height !== h) {
    game.scale.resize(w, h);
  }
  game.scale.setZoom(1 / RENDER_SCALE);
  game.canvas.style.width = `${cssW()}px`;
  game.canvas.style.height = `${cssH()}px`;
}

// 先载入内嵌碑刻宋体（197KB 子集、内联 data URL 本地解码；失败或超时静默回退系统宋体），
// 保证 Phaser 栅格化标题/卡名 Text 时读到的就是最终字体，而不是先画一遍雅黑再留着旧贴图。
loadEmbeddedSerifFont().finally(() => startGame());
