/**
 * 入口文件 - Phaser 游戏配置
 * 游戏视口 960×540（横屏），世界地图 2880×1620（9倍），相机跟随玩家
 * 移动端竖屏时自动适配
 */
import Phaser from 'phaser';
import { BootScene } from './scenes/BootScene';
import { MenuScene } from './scenes/MenuScene';
import { CinematicMenuScene } from './scenes/CinematicMenuScene';
import { GameScene } from './scenes/GameScene';
import { UIScene } from './scenes/UIScene';
import { GameOverScene } from './scenes/GameOverScene';
import { CodexScene } from './scenes/CodexScene';
import { GuideScene } from './scenes/GuideScene';
import { RENDER_SCALE } from './utils/render';
import { initMiniToolStorage, setKeepScreenOn } from './platform/miniTool';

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

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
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
  // 本项目零音频（无 this.sound / 无 AudioContext 调用）：不建声音管理器，
  // 少一个容器里可能被限制的初始化路径，也省一点内存。
  audio: { noAudio: true },
  render: {
    antialias: true,
    pixelArt: false,
  },
  scene: [
    BootScene, MenuScene, CinematicMenuScene, CodexScene, GuideScene,
    GameScene, UIScene, GameOverScene,
  ],
};

/**
 * 启动流程。
 *
 * 容器存储是异步接口，必须在建游戏之前把存档灌进内存 —— 各场景 create() 里都是同步读档。
 * 预热失败不阻断启动：内存兜底，本次会话不持久化。
 */
function setSplashStatus(text: string): void {
  const status = document.querySelector('#boot-splash [data-role="status"]');
  if (status) status.textContent = text;
}

function removeSplash(): void {
  const splash = document.getElementById('boot-splash');
  if (splash) splash.remove();
}

function showBootError(): void {
  setSplashStatus('载入失败，请退出后重新打开');
}

/** 预热上限：再慢也不许把开局拖住（容器 SDK 异常时可能永不回调） */
const STORAGE_PREPARE_MAX_MS = 2500;
/** 看门狗：这么久还没进游戏，就把失败原因写在首屏上，别让用户对着转圈猜 */
const BOOT_WATCHDOG_MS = 12000;

async function boot(): Promise<void> {
  setSplashStatus('读取存档…');
  try {
    // 预热内部每一步都有超时，这里再兜一层总上限：任何异常都按「本次不持久化」继续
    await Promise.race([
      initMiniToolStorage(),
      new Promise((r) => setTimeout(r, STORAGE_PREPARE_MAX_MS)),
    ]);
  } catch (e) {
    // 预热出错也不能挡着开局：内存兜底
    console.warn('[boot] 存储预热失败', e);
  }

  setSplashStatus('载入引擎…');
  const game = new Phaser.Game(config);
  // 暴露game对象到window用于测试
  (window as any).PhaserGame = game;

  const onGameReady = (): void => {
    removeSplash();
    // 游戏进行时申请屏幕常亮（客户端 9.55+，失败只打日志）
    setKeepScreenOn(true);
  };
  game.events.once(Phaser.Core.Events.READY, onGameReady);

  // Phaser 在 `document.readyState` 已是 interactive/complete 时会**同步**跑完 boot，
  // READY 在构造函数里就发完了，上面那行 once 永远等不到 —— 经典脚本 defer 正好是这个情形。
  // 所以补一条：立即判一次 + 轮询兜底。
  if (game.isBooted) {
    onGameReady();
  } else {
    const poll = window.setInterval(() => {
      if (!game.isBooted) return;
      window.clearInterval(poll);
      if (document.getElementById('boot-splash')) onGameReady();
    }, 100);
    window.setTimeout(() => window.clearInterval(poll), BOOT_WATCHDOG_MS);
  }

  window.addEventListener('pagehide', () => setKeepScreenOn(false));

  // 首屏没被移除 = 引擎没起来（渲染上下文失败 / 场景 create 抛错），给出可读提示
  window.setTimeout(() => {
    if (document.getElementById('boot-splash')) showBootError();
  }, BOOT_WATCHDOG_MS);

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
  window.addEventListener('resize', handleResize);
  window.addEventListener('orientationchange', () => setTimeout(handleResize, 120));
}

void boot().catch((e) => {
  console.error('[boot] 启动失败', e);
  showBootError();
});

