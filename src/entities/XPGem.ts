/**
 * 灵石（经验宝石）- 妖兽掉落
 * 玩家靠近自动吸引并拾取
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { bakeArt } from '../utils/artCache';

import { WORLD_DEPTH } from '../utils/depth';
import { PLAYER_BODY_RADIUS } from '../systems/SpellConstants';
/** 灵石画布边长（光晕半径 9） */
const GEM_ART_SIZE = 28;
/** 灵石判定半径（`setCircle` 用的值，1×1 底图下 offset 需按 0.5 − r 回正） */
const GEM_BODY_RADIUS = 6;
/**
 * 贴脸必收半径：玩家半径 + 灵石半径 + 2 px 余量。
 * 物理 overlap 只保证「一帧内位置重叠」，高速 + 掉帧会穿过去（见 update 注释）。
 */
export const GEM_COLLECT_RADIUS = PLAYER_BODY_RADIUS + GEM_BODY_RADIUS + 2;
/** 吸附速度上限（px/s）：60 fps 下每帧 12 px，仍在判定圈直径以内 */
const GEM_ATTRACT_MAX_SPEED = 720;

/** 绘制灵石本体（局部坐标）。浮动与闪烁由 Image 的位置/透明度实现 */
function drawGemArt(g: Phaser.GameObjects.Graphics, cx: number, cy: number): void {
  // 光晕
  g.fillStyle(COLORS.GEM_GLOW, 0.3);
  g.fillCircle(cx, cy, 9);
  // 菱形灵石
  g.fillStyle(COLORS.GEM, 1);
  g.fillTriangle(cx, cy - 6, cx + 5, cy, cx, cy + 6);
  g.fillTriangle(cx, cy - 6, cx - 5, cy, cx, cy + 6);
  // 高光
  g.fillStyle(COLORS.WHITE, 0.8);
  g.fillTriangle(cx - 1, cy - 4, cx + 2, cy - 2, cx - 1, cy);
}

/** 取（并首次烘焙）灵石纹理 */
function gemTexture(scene: Phaser.Scene): string {
  return bakeArt(scene, 'gem/shape', GEM_ART_SIZE, drawGemArt);
}

export class XPGem extends Phaser.Physics.Arcade.Sprite {
  public xp: number;
  private art: Phaser.GameObjects.Image;
  /** 是否正在被吸引 */
  private attracting = false;
  /** 浮动相位 */
  private phase = Math.random() * Math.PI * 2;
  /** 生命周期（2026-11-30：10 → 20 秒，给玩家更多回收窗口） */
  private life = 20;
  /** 已被强制吸附（灵石数量超上限时由场景调用，无视拾取半径） */
  private forced = false;
  /** 闪烁警示（最后3秒） */
  private warnFlash = 0;

  constructor(scene: Phaser.Scene, x: number, y: number, xp: number) {
    super(scene, x, y, 'gem_body');
    scene.add.existing(this);
    scene.physics.add.existing(this);

    this.xp = xp;
    // 1×1 底图：`setCircle(r, 0, 0)` 会把判定圈推到右下 (r − 0.5)，正解 `0.5 − r`
    this.setCircle(
      GEM_BODY_RADIUS,
      0.5 - GEM_BODY_RADIUS,
      0.5 - GEM_BODY_RADIUS,
    );
    // 初始弹出速度
    const a = Math.random() * Math.PI * 2;
    this.setVelocity(Math.cos(a) * 60, Math.sin(a) * 60);
    // 阻尼
    (this.body as Phaser.Physics.Arcade.Body).setDrag(80, 80);

    this.art = scene.add.image(x, y, gemTexture(scene)).setDepth(WORLD_DEPTH.GEM);
  }

  /**
   * 强制吸附：无视拾取半径直接飞向玩家。
   * 灵石数量超过软上限时由场景批量调用 —— 目的是让堆积的灵石尽快被收走，
   * 既限制同屏对象数量，又不会让玩家白白损失经验。
   */
  forceAttract(): void {
    if (this.forced) return;
    this.forced = true;
    this.attracting = true;
    // 去掉阻尼：阻尼 80 是为「掉落时向外弹出」调的，实测会把 300px/s 的吸附速度
    // 压到约 45px/s（灵石从远处飞过来时要跑好几秒）。正常拾取因为距离近所以没暴露。
    (this.body as Phaser.Physics.Arcade.Body).setDrag(0, 0);
  }

  /**
   * 推进一帧。
   *
   * @returns 是否已贴到玩家身上 —— 调用方据此**直接收取**，不要只依赖 `physics.overlap`。
   *
   * 为什么需要这条兜底：吸附速度最高 700+，一帧位移可能超过判定圈直径
   * （玩家 14 + 灵石 6 = 20 px）。掉帧或一次吸几十颗时，灵石会**穿过**玩家；
   * 下一帧方向反转再穿回来，表现就是「一圈灵石围着老雷疯狂旋转」，永远捡不到。
   * 距离判据与帧率无关，是这条链唯一可靠的下限。
   */
  update(dt: number, playerX: number, playerY: number, pickupRange: number): boolean {
    // 生命衰减
    this.life -= dt;
    if (this.life <= 0) {
      this.destroy();
      return false;
    }
    this.warnFlash += dt * 8;
    this.phase += dt * 4;
    // 检测吸引
    const dist = Phaser.Math.Distance.Between(this.x, this.y, playerX, playerY);
    // 贴脸必收：与物理 overlap 双保险，先判再动，避免又飞出去一帧
    if (dist <= GEM_COLLECT_RADIUS) return true;
    if (dist < pickupRange) {
      this.attracting = true;
    }
    // 强制吸附的灵石不受出场边界限制，必定送达
    if (this.forced) this.attracting = true;
    if (this.attracting) {
      const angle = Phaser.Math.Angle.Between(this.x, this.y, playerX, playerY);
      // 必须夹紧为正速度：原式在 dist > pickupRange 时会算出负值，
      // 使灵石反向飞离玩家。正常流程只在 dist < pickupRange 时进入该分支，
      // 所以这个隐患一直没暴露；强制吸附（forceAttract）会从远处进入，必须夹紧。
      // 上限 720：再快就会一帧跨过判定圈（穿透），那条路只能靠上面的距离兜底收。
      const speed = Math.min(
        GEM_ATTRACT_MAX_SPEED,
        Math.max(300, 300 + (pickupRange - dist) * 4),
      );
      this.setVelocity(Math.cos(angle) * speed, Math.sin(angle) * speed);
    }
    this.syncArt();
    return false;
  }

  /** 同步渲染：浮动做成位置偏移，闪烁做成整体透明度 */
  private syncArt(): void {
    const float = Math.sin(this.phase) * 2;
    this.art.setPosition(this.x, this.y + float);
    // 最后 3 秒闪烁警示
    this.art.setAlpha(this.life < 3 && Math.floor(this.warnFlash) % 2 !== 0 ? 0.3 : 1);
  }

  destroy(fromScene?: boolean): void {
    this.art.destroy();
    super.destroy(fromScene);
  }
}
