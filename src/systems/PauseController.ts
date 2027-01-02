/**
 * PauseController —— 暂停 / HUD 显隐 / ESC 暂停菜单（GameScene 拆分第 2 步）。
 *
 * 状态分工：
 *   - `paused`：GameScene 自己接管的暂停（pauseForOverlay / resumeGame），只停物理并配合 update 早退；
 *   - `pauseOverlay`：ESC 暂停菜单容器（含主菜单 / 设置子页两种视图）；
 *   - `subPanelOpen`：暂停菜单之上打开了 UIScene 的「修行录 / 伤害统计」PanelFrame（走 pauseScene:'Game'）。
 *     PanelFrame 打开期间 Game 场景被 pause，其键盘不派发事件，故 ESC 只关子面板、回到暂停菜单；
 *     子面板关闭回调里恢复暂停菜单可见，再按 ESC 才真正恢复游戏。
 *   - 属性面板 / 图鉴正常从 HUD 打开时走 PanelFrame.pauseScene，不经过这里。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { UI_DEPTH } from '../utils/depth';
import { FONT_SANS, FONT_SERIF } from '../ui/LacquerStyle';
import { paintChamfer, CINE_GOLD_HEX } from '../ui/CinematicStyle';
import { createActionButton, ActionButtonHandle } from '../ui/ActionButton';
import { shouldShowKeyboardHints } from '../ui/Keycap';
import {
  getGameSettings, updateGameSettings, cycleStep,
  GAME_VOLUME_STEPS, GAME_SHAKE_STEPS,
} from './GameSettings';

export interface PauseHost {
  scene: Phaser.Scenes.ScenePlugin;
  gameScene: Phaser.Scene;
  add: Phaser.GameObjects.GameObjectFactory;
  physics: Phaser.Physics.Arcade.ArcadePhysics;
  getCameraCenter(): { cx: number; cy: number; w: number; h: number };
  /** 是否允许 ESC 进入暂停（游戏结束 / 已有弹窗时不响应） */
  canTogglePause(): boolean;
  /** GameScene 完整弹窗暂停入口（冻结镜头 lerp、挂起摇杆、清世界播报并置 paused） */
  enterPause(): void;
  /** GameScene 完整恢复入口（恢复镜头 lerp、摇杆、物理与 paused） */
  exitPause(): void;
  /** 在暂停菜单之上打开修行录或伤害统计，关闭后调用 onClosed；返回是否成功打开 */
  openSubPanel(kind: 'stats' | 'damage', onClosed: () => void): boolean;
  /** 重开本局（负责清理本层暂停态） */
  restartRun(): void;
  /** 返回偏好主菜单（负责清理本层暂停态） */
  returnToMenu(): void;
}

export class PauseController {
  paused = false;
  pauseOverlay?: Phaser.GameObjects.Container;
  hudVisible = true;

  private viewMode: 'menu' | 'settings' = 'menu';
  private pendingConfirm: 'restart' | 'menu' | null = null;
  private subPanelOpen = false;
  private subPanelDone?: () => void;

  constructor(private readonly host: PauseHost) {}

  /** HUD 显隐：UIScene 只 setVisible 时输入仍生效，必须同步开关输入 */
  setHudVisible(v: boolean): void {
    this.hudVisible = v;
    if (this.host.scene.isActive('UI')) this.host.scene.setVisible(v, 'UI');
    this.applyUiInput();
  }

  /** 同步 UIScene 输入：暂停菜单开着时关掉 HUD 输入；子面板打开期间临时放行给 PanelFrame */
  applyUiInput(): void {
    if (!this.host.scene.isActive('UI')) return;
    const ui = this.host.scene.get('UI');
    ui.input.enabled = this.subPanelOpen || (this.hudVisible && !this.pauseOverlay);
  }

  /** 清掉 ESC 暂停菜单（不改变 paused） */
  clearPauseOverlay(): void {
    const subDone = this.subPanelDone;
    this.subPanelDone = undefined;
    this.subPanelOpen = false;
    this.pauseOverlay?.destroy(true);
    this.pauseOverlay = undefined;
    this.viewMode = 'menu';
    this.pendingConfirm = null;
    if (subDone) subDone();
    this.applyUiInput();
  }

  /** 弹窗接管暂停：先收掉 ESC 暂停菜单，避免两层遮罩叠在一起 */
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

  /** ESC / 触屏暂停按钮 切换暂停 */
  togglePause(): void {
    if (this.subPanelOpen) return;
    if (this.paused && this.pauseOverlay) {
      // 设置子页里按 ESC 只退回暂停主菜单
      if (this.viewMode === 'settings') {
        this.showPauseOverlay('menu');
        return;
      }
      this.host.exitPause();
      this.setHudVisible(true);
      return;
    }
    if (!this.host.canTogglePause()) return;
    if (this.paused) return; // 已被其它弹窗暂停
    this.host.enterPause();
    this.pendingConfirm = null;
    this.setHudVisible(false);
    this.showPauseOverlay('menu');
  }

  /** 从暂停菜单打开属性 / 伤害面板：暂停菜单先隐藏，子面板关闭后回来 */
  private openSubPanel(kind: 'stats' | 'damage'): void {
    if (this.subPanelOpen || !this.pauseOverlay) return;
    this.subPanelOpen = true;
    this.pendingConfirm = null;
    this.pauseOverlay.setVisible(false);
    this.host.scene.setVisible(true, 'UI');
    this.applyUiInput();

    let finished = false;
    const finish = (): void => {
      if (finished) return;
      finished = true;
      if (this.subPanelDone === finish) this.subPanelDone = undefined;
      this.subPanelOpen = false;
      if (this.pauseOverlay?.active) {
        this.pauseOverlay.setVisible(true);
        if (!this.hudVisible) this.host.scene.setVisible(false, 'UI');
      }
      this.applyUiInput();
    };
    this.subPanelDone = finish;
    const opened = this.host.openSubPanel(kind, finish);
    if (!opened) finish();
  }

  private showPauseOverlay(mode: 'menu' | 'settings'): void {
    this.pauseOverlay?.destroy(true);
    this.pauseOverlay = undefined;
    this.viewMode = mode;
    this.pendingConfirm = null;

    const { cx, cy, w, h } = this.host.getCameraCenter();
    const add = this.host.add;
    const isMenu = mode === 'menu';
    const panelW = Math.min(384, w - 28);
    const desiredH = isMenu ? 456 : 340;
    const panelH = Math.min(desiredH, h - 22);
    const panelTop = cy - panelH / 2;
    const headerH = isMenu ? 82 : 78;
    const footerH = 32;
    const count = isMenu ? 6 : 4;
    const gap = 9;
    const avail = panelH - headerH - footerH - 16;
    const btnH = Phaser.Math.Clamp(Math.floor((avail - (count - 1) * gap) / count), 26, 44);
    const btnFont = btnH < 36 ? 14 : 16;
    const btnW = Math.min(284, panelW - 48);

    const items: Phaser.GameObjects.GameObject[] = [];
    const mask = add.rectangle(cx, cy, w + 80, h + 80, COLORS.BLACK, 0.78).setInteractive().setDepth(-10);
    items.push(mask);

    const bg = add.graphics();
    paintChamfer(bg, cx - panelW / 2, panelTop, panelW, panelH, {
      cut: 12, fill: 0x0e1314, fillAlpha: 0.97, stroke: CINE_GOLD_HEX, strokeAlpha: 0.6, lineWidth: 1.4,
    });
    paintChamfer(bg, cx - panelW / 2 + 5, panelTop + 5, panelW - 10, panelH - 10, {
      cut: 9, fillAlpha: 0, shadow: false, stroke: CINE_GOLD_HEX, strokeAlpha: 0.18, lineWidth: 1,
    });
    bg.fillStyle(0xc9a86a, 0.6);
    bg.fillRect(cx - panelW / 2 + 14, panelTop + 1.5, panelW - 28, 1.5);
    items.push(bg);

    const title = add.text(cx, panelTop + 34, isMenu ? '暂  停' : '设  置', {
      fontFamily: FONT_SERIF,
      fontSize: '32px',
      color: '#f0d49a',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    items.push(title);

    const rule = add.graphics();
    const ruleY = panelTop + 62;
    rule.lineStyle(1, 0xc9a86a, 0.45);
    rule.lineBetween(cx - 86, ruleY, cx - 14, ruleY);
    rule.lineBetween(cx + 14, ruleY, cx + 86, ruleY);
    rule.fillStyle(0xc9a86a, 0.8);
    rule.fillPoints([
      new Phaser.Geom.Point(cx, ruleY - 4), new Phaser.Geom.Point(cx + 4, ruleY),
      new Phaser.Geom.Point(cx, ruleY + 4), new Phaser.Geom.Point(cx - 4, ruleY),
    ], true);
    items.push(rule);

    const root = add.container(0, 0, items);
    root.setDepth(UI_DEPTH.TOP);

    const addBtn = (index: number, label: string, primary: boolean, onClick: () => void): ActionButtonHandle => {
      const y = panelTop + headerH + btnH / 2 + index * (btnH + gap);
      const handle = createActionButton(this.host.gameScene, 0, 0, {
        label, width: btnW, height: btnH, fontSize: btnFont, primary, onClick,
      });
      handle.setPosition(cx, y);
      root.add(handle.container);
      return handle;
    };

    if (isMenu) {
      addBtn(0, '继续修行', true, () => this.togglePause());
      addBtn(1, '修行录 · 属性与法术', false, () => this.openSubPanel('stats'));
      addBtn(2, '伤害统计', false, () => this.openSubPanel('damage'));
      addBtn(3, '设置 · 音量与震屏', false, () => this.showPauseOverlay('settings'));

      let restartHandle: ActionButtonHandle;
      let menuHandle: ActionButtonHandle;
      const syncConfirmLabels = (): void => {
        restartHandle.setLabel(this.pendingConfirm === 'restart' ? '再点一次确认重开' : '重新渡劫');
        menuHandle.setLabel(this.pendingConfirm === 'menu' ? '再点一次确认返回' : '返回主菜单');
      };
      restartHandle = addBtn(4, '重新渡劫', false, () => {
        if (this.pendingConfirm === 'restart') {
          this.host.exitPause();
          this.setHudVisible(true);
          this.host.restartRun();
          return;
        }
        this.pendingConfirm = 'restart';
        syncConfirmLabels();
      });
      menuHandle = addBtn(5, '返回主菜单', false, () => {
        if (this.pendingConfirm === 'menu') {
          this.host.exitPause();
          this.setHudVisible(true);
          this.host.returnToMenu();
          return;
        }
        this.pendingConfirm = 'menu';
        syncConfirmLabels();
      });

    } else {
      const makeLabels = (): void => {
        const s = getGameSettings();
        const pct = Math.round(s.volume * 100);
        soundBtn.setLabel(s.muted ? '音效：已静音' : '音效：开启');
        volumeBtn.setLabel(`主音量：${pct}%${s.muted ? '（静音中）' : ''}`);
        const shakeLabel = s.shakeScale >= 0.99 ? '标准 100%' : (s.shakeScale <= 0.01 ? '关闭 0%' : '轻柔 50%');
        shakeBtn.setLabel(`震屏强度：${shakeLabel}`);
      };
      let soundBtn: ActionButtonHandle;
      let volumeBtn: ActionButtonHandle;
      let shakeBtn: ActionButtonHandle;
      soundBtn = addBtn(0, '', false, () => {
        updateGameSettings({ muted: !getGameSettings().muted });
        makeLabels();
      });
      volumeBtn = addBtn(1, '', false, () => {
        updateGameSettings({ volume: cycleStep(GAME_VOLUME_STEPS, getGameSettings().volume) });
        makeLabels();
      });
      shakeBtn = addBtn(2, '', false, () => {
        updateGameSettings({ shakeScale: cycleStep(GAME_SHAKE_STEPS, getGameSettings().shakeScale) });
        makeLabels();
      });
      addBtn(3, '返回上级', true, () => this.showPauseOverlay('menu'));
      makeLabels();
    }

    const kbHint = shouldShowKeyboardHints();
    const hintText = isMenu
      ? (kbHint ? 'ESC 继续修行' : '点按「继续修行」恢复')
      : (kbHint ? 'ESC 返回上级 · 设置自动保存' : '设置自动保存');
    const hint = add.text(cx, panelTop + panelH - 19, hintText, {
      fontFamily: FONT_SANS,
      fontSize: '11px',
      color: '#cfc6b4',
    }).setOrigin(0.5);
    root.add(hint);

    this.pauseOverlay = root;
    this.applyUiInput();
  }
}
