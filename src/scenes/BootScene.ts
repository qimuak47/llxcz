import { applyRenderScale } from '../utils/render';
/**
 * BootScene - 启动场景
 * 生成 1x1 像素纹理（用作 Physics Sprite 基底），然后跳转菜单
 * 所有视觉用 Graphics 实时绘制，无需外部图片
 */
import Phaser from 'phaser';

import { COLORS } from '../utils/colors';
import { getPreferredMenuScene } from '../systems/MenuPreference';
import { prewarmPlayerArt } from '../entities/PlayerArt';
import { prewarmBoltArt } from '../entities/SpellProjectile';
import { prewarmGodHandArt } from '../entities/GodHand';
import { prewarmStatusIcons } from '../entities/StatusIcon';
export class BootScene extends Phaser.Scene {
  constructor() {
    super('Boot');
  }

  create(): void {
    applyRenderScale(this);
    // 生成 1x1 白色像素纹理，作为所有 sprite 的基底
    const gfx = this.add.graphics();
    gfx.fillStyle(COLORS.WHITE, 0);  // 完全透明
    gfx.fillRect(0, 0, 1, 1);
    gfx.generateTexture('player_body', 1, 1);
    gfx.generateTexture('enemy_body', 1, 1);
    gfx.generateTexture('proj_body', 1, 1);
    gfx.generateTexture('gem_body', 1, 1);
    gfx.destroy();

    // 主角的 8 帧纹理（6 行走 + 2 待机）+ 影子，提前烘掉。
    // 放到进场第一帧烘会触发 8 次建画布 + GPU 上传，开局必掉一帧。
    prewarmPlayerArt(this);
    // 弹体造型（含石柱 / 火球 / 回旋剑 / 飞刃的多帧动画）也一次烘完：
    // 懒烘的话第一次出现会连做 8 次纹理上传，正好卡在最激烈的那一帧。
    prewarmBoltArt(this);
    // 终局 boss 的两张手掌 + 法印：懒烘会把建画布挪到「神之手降临」那一帧
    prewarmGodHandArt(this);
    // 妖兽的减速 / 中毒标记：每只妖兽一张 Image 而不是一个 Graphics。
    // 不预热的话第一次中毒会现建三张画布，卡在最激烈的帧上。
    prewarmStatusIcons(this);

    // 适配缩放
    this.scale.refresh();

    // 跳转菜单
    this.scene.start(getPreferredMenuScene());
  }
}
