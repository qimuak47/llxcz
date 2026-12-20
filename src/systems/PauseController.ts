/**
 * PauseController —— 暂停 / HUD 显隐 / ESC 暂停遮罩（GameScene 拆分第 2 步）。
 *
 * 持有三份状态：paused（GameScene 自己接管的暂停）、pauseOverlay（ESC 遮罩）、hudVisible。
 * 升级三选一 / 坊市 / 天劫奖励等弹窗通过 pauseForOverlay / resumeGame 进出暂停，
 * 保证不会留下孤儿遮罩。属性面板 / 图鉴走 PanelFrame.pauseScene，不经过这里。
 */
import Phaser from 'phaser';
import { COLORS, COLOR_STR } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { FONT_SANS, FONT_SERIF } from '../ui/LacquerStyle';

export interface PauseHost {
  scene: Phaser.Scenes.ScenePlugin;
  add: Phaser.GameObjects.GameObjectFactory;
  physics: Phaser.Physics.Arcade.ArcadePhysics;
  getCameraCenter(): { cx: number; cy: number; w: number; h: number };
  /** 是否允许 ESC 暂停（游戏结束 / 已有弹窗时不响应） */
  canTogglePause(): boolean;
}

export class PauseController {
  paused = false;
  pauseOverlay?: Phaser.GameObjects.Container;
  hudVisible = true;

  constructor(private readonly host: PauseHost) {}

  /**
   * HUD 显隐。UIScene 是独立场景，只 setVisible 时输入仍然生效（隐身按钮还能被点），
   * 所以这里必须连输入一起关。
   */
  setHudVisible(v: boolean): void {
    this.hudVisible = v;
    if (this.host.scene.isActive('UI')) this.host.scene.setVisible(v, 'UI');
    this.applyUiInput();
  }

  /** 根据「HUD 是否显示 + 是否有暂停遮罩」同步 UIScene 的输入开关 */
  applyUiInput(): void {
    if (!this.host.scene.isActive('UI')) return;
    const ui = this.host.scene.get('UI');
    ui.input.enabled = this.hudVisible && !this.pauseOverlay;
  }

  /**
   * 清掉 ESC 暂停遮罩（不改变 paused）。
   * 弹窗接管暂停时若还留着这层遮罩，关闭弹窗只会恢复游戏、留下半透明黑罩。
   */
  clearPauseOverlay(): void {
    this.pauseOverlay?.destroy(true);
    this.pauseOverlay = undefined;
    this.applyUiInput();
  }

  /** 弹窗接管暂停：先收掉 ESC 暂停遮罩，避免两层遮罩叠在一起 */
  pauseForOverlay(): void {
    this.clearPauseOverlay();
    this.paused = true;
    this.host.physics.pause();
  }

  /** 恢复游戏：所有弹窗关闭统一走这里，保证不留下孤儿暂停遮罩 */
  resumeGame(): void {
    this.paused = false;
    this.host.physics.resume();
    this.clearPauseOverlay();
  }

  /** ESC 切换暂停 */
  togglePause(): void {
    if (!this.host.canTogglePause()) return;
    // 已被其它系统暂停（且不是 ESC 暂停）：不接管
    if (this.paused && !this.pauseOverlay) return;
    if (this.paused) {
      this.resumeGame();
    } else {
      // 走 pauseForOverlay：顺带清掉可能残留的孤儿遮罩（自愈）
      this.pauseForOverlay();
      this.showPauseOverlay();
    }
  }

  private showPauseOverlay(): void {
    const { cx, cy, w, h } = this.host.getCameraCenter();
    const add = this.host.add;
    const mask = add.rectangle(cx, cy, w, h, COLORS.BLACK, 0.6);
    const text = add.text(cx, cy - 4, '暂  停', {
      fontFamily: FONT_SERIF,
      fontSize: '48px',
      color: '#f0d49a',
      fontStyle: 'bold',
      stroke: '#1a1209',
      strokeThickness: 4,
    }).setOrigin(0.5);
    // 标题下金线 + 小菱形（与弹窗 / 主菜单标题同一套收口）
    const rule = add.graphics();
    for (const sx of [-1, 1]) {
      rule.lineStyle(1, 0xc9a86a, 0.55);
      rule.lineBetween(cx + sx * 18, cy + 38, cx + sx * 92, cy + 38);
      rule.fillStyle(0xc9a86a, 0.75);
      rule.fillTriangle(
        cx + sx * 96, cy + 38,
        cx + sx * 102, cy + 34.6,
        cx + sx * 102, cy + 41.4,
      );
    }
    const hint = add.text(cx, cy + 60, '按 ESC 继续', {
      fontFamily: FONT_SANS,
      fontSize: '15px',
      color: '#b3aa98',
    }).setOrigin(0.5);
    this.pauseOverlay = add.container(0, 0, [mask, text, rule, hint]);
    this.pauseOverlay.setDepth(UI_DEPTH.TOP);
    // 暂停遮罩在 GameScene 里，必须关掉上层 UIScene 的输入，否则暂停中还能点爆种
    this.applyUiInput();
  }
}
