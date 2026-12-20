/**
 * 先天灵宝实体 - 自动行动，不需要玩家操作
 * 每个灵宝有独立的行动逻辑和视觉
 * 所有灵宝严格锁定在玩家坐标附近，不漂移
 */
import Phaser from 'phaser';
import {
  SpiritTreasureId, BU_GU_PO_FA_CLEANSE_INTERVAL, SPIRIT_TREASURE_POOL,
  ZHAN_YAN_LUO_INTERVAL, ZHAN_YAN_LUO_RANGE,
} from '../systems/SpiritTreasureSystem';

import { COLORS } from '../utils/colors';
import { bakeArt } from '../utils/artCache';
import { WORLD_DEPTH } from '../utils/depth';

/**
 * 「不顾破法之责」的静置件：柔光 + 银棍（两端金帽）。
 *
 * 这件灵宝原先整件是一个每帧 `clear()` 重画的 Graphics，其中 4 个 `fillRoundedRect`
 * 与 5 个 `fillCircle` 每帧都要重新三角化：实测 297 条指令、**0.92 ms/帧**，
 * 是灵宝里唯一真正贵的（斩阎罗 0.06 ms、缚苍龙 0.15 ms —— 后两者以描边为主，不进 Earcut）。
 * 这里把「不旋转的部分」（光晕 + 棍身）烘成一张纹理，「旋转的部分」（符文环）烘成另一张，
 * 运行时只剩两个四边形 + 一次 setRotation。
 */
function bakeBuGuRod(scene: Phaser.Scene): string {
  return bakeArt(scene, 'ui/spirit/bugu-rod', 72, (g, cx, cy) => {
    // 柔光
    g.fillStyle(COLORS.TEXT_GOLD, 0.07);
    g.fillCircle(cx, cy, 28);
    // 棍身：深色描边 + 银面 + 高光
    g.fillStyle(0x263238, 0.9);
    g.fillRoundedRect(cx - 18, cy - 5.5, 36, 11, 5.5);
    g.fillStyle(0xcfd8dc, 1);
    g.fillRoundedRect(cx - 17, cy - 4, 34, 8, 4);
    g.fillStyle(COLORS.WHITE, 0.5);
    g.fillRoundedRect(cx - 14, cy - 2.5, 28, 1.6, 0.8);
    // 两端金帽 + 高光
    for (const dx of [-17, 17]) {
      g.fillStyle(COLORS.TEXT_GOLD, 1);
      g.fillCircle(cx + dx, cy, 4.6);
      g.fillStyle(0xfff8e1, 0.8);
      g.fillCircle(cx + dx - 1, cy - 1.4, 1.6);
    }
  });
}

/** 「不顾破法之责」的符文环：两段弧 + 四枚符点，以纹理中心为轴，运行时整体旋转 */
function bakeBuGuRing(scene: Phaser.Scene): string {
  return bakeArt(scene, 'ui/spirit/bugu-ring', 64, (g, cx, cy) => {
    g.lineStyle(1.5, COLORS.TEXT_GOLD, 0.38);
    g.beginPath();
    g.arc(cx, cy, 24, 0, 2.2);
    g.strokePath();
    g.beginPath();
    g.arc(cx, cy, 24, 3.3, 5.5);
    g.strokePath();
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2;
      g.fillStyle(0xfff3c4, 0.75);
      g.fillCircle(cx + Math.cos(a) * 24, cy + Math.sin(a) * 24, 1.8);
    }
  });
}
export class SpiritTreasureEntity extends Phaser.GameObjects.Container {
  public id: SpiritTreasureId;
  /**
   * 显示名（从灵宝池查出）。
   * 伤害明细要按「斩阎罗 / 缚苍龙」分项，池里已有中文名，不在这里另写一份。
   */
  public name: string;
  private gfx: Phaser.GameObjects.Graphics;
  private actionTimer = 0;
  private phase = 0;
  /** 缚苍龙专用：每秒伤害计时器 */
  private dpsTimer = 0;
  /** 缚苍龙专用：已伤害敌人集合（每秒重置） */
  public dpsHitSet: Set<any> = new Set();
  /** 缚苍龙专用：当前扫描线端点坐标（供碰撞检测用） */
  public scanLineEnd: { x: number; y: number } = { x: 0, y: 0 };
  /** 斩阎罗专用：劈砍动画计时 */
  private slashAnimTimer = 0;
  /** 斩阎罗专用：本次劈砍的朝向（世界坐标角度） */
  private slashAngle = 0;
  /** 「不顾破法之责」专用：烘焙好的棍身 / 符文环贴图（其余灵宝不用） */
  private rodSprite?: Phaser.GameObjects.Image;
  private ringSprite?: Phaser.GameObjects.Image;

  constructor(scene: Phaser.Scene, x: number, y: number, id: SpiritTreasureId) {
    super(scene, x, y);
    this.id = id;
    this.name = SPIRIT_TREASURE_POOL.find(p => p.id === id)?.name ?? id;
    this.gfx = scene.add.graphics();
    this.gfx.setDepth(WORLD_DEPTH.SPIRIT_TREASURE);

    // 不顾破法之责：整件烘成两张贴图，不再走逐帧 Graphics
    if (id === 'bu_gu_po_fa') {
      this.gfx.setVisible(false);
      this.rodSprite = scene.add.image(x, y, bakeBuGuRod(scene)).setDepth(WORLD_DEPTH.SPIRIT_TREASURE);
      this.ringSprite = scene.add.image(x, y, bakeBuGuRing(scene)).setDepth(WORLD_DEPTH.SPIRIT_TREASURE);
    }

    if (id === 'zhan_yan_luo') this.actionTimer = ZHAN_YAN_LUO_INTERVAL;
    else if (id === 'bu_gu_po_fa') this.actionTimer = BU_GU_PO_FA_CLEANSE_INTERVAL;

    scene.add.existing(this);
    this.setDepth(WORLD_DEPTH.SPIRIT_TREASURE);
  }

  /** 每帧更新，返回 {action: string, target?: {x,y}} 表示触发了行动 */
  update(dt: number, playerX: number, playerY: number, nearestEnemy: { x: number; y: number } | null): { action: string; targetX?: number; targetY?: number } | null {
    this.phase += dt * 2;
    this.actionTimer -= dt;
    if (this.slashAnimTimer > 0) this.slashAnimTimer -= dt;

    // 所有灵宝严格锁定在玩家坐标
    this.x = playerX;
    this.y = playerY;

    this.draw(playerX, playerY);

    // 行动触发
    if (this.actionTimer <= 0) {
      if (this.id === 'zhan_yan_luo') {
        // 与杀伐之斧同一条「待敌」规则：攻击就绪后，范围内没有可命中目标就不空劈，
        // 而是保持就绪（计时器停在 0、不重置也不播刀光）；目标进入攻击半径的这一帧立刻斩击。
        const dx = nearestEnemy ? nearestEnemy.x - playerX : 0;
        const dy = nearestEnemy ? nearestEnemy.y - playerY : 0;
        const inRange = !!nearestEnemy && dx * dx + dy * dy <= ZHAN_YAN_LUO_RANGE * ZHAN_YAN_LUO_RANGE;
        if (!inRange) {
          this.actionTimer = 0;
        } else {
          this.actionTimer = ZHAN_YAN_LUO_INTERVAL;
          this.slashAnimTimer = 0.3;
          this.slashAngle = Math.atan2(dy, dx);
          return { action: 'zhan_yan_luo_slash', targetX: nearestEnemy!.x, targetY: nearestEnemy!.y };
        }
      } else if (this.id === 'bu_gu_po_fa') {
        this.actionTimer = BU_GU_PO_FA_CLEANSE_INTERVAL;
        return { action: 'bu_gu_po_fa_cleanse' };
      }
    }

    // 缚苍龙：每秒清一次「已扫击」记录。
    // 真正的扫击判定在 GameScene 里每帧做 —— 金索是持续旋转的（2 秒一圈），
    // 只在每秒这一帧采样会漏掉绝大多数「扫过」的瞬间（站在范围内的怪十几秒才吃一次）。
    if (this.id === 'fu_cang_long') {
      this.dpsTimer -= dt;
      if (this.dpsTimer <= 0) {
        this.dpsTimer = 1;
        this.dpsHitSet.clear();
      }
    }

    return null;
  }

  /** 检查点是否在扫描线附近（碰撞检测） */
  isPointNearScanLine(px: number, py: number, threshold: number): boolean {
    // 扫描线从玩家中心到 scanLineEnd，检测点到线段的距离
    const x1 = this.x, y1 = this.y;
    const x2 = this.scanLineEnd.x, y2 = this.scanLineEnd.y;
    const dx = x2 - x1, dy = y2 - y1;
    const lenSq = dx * dx + dy * dy;
    if (lenSq === 0) return false;
    let t = ((px - x1) * dx + (py - y1) * dy) / lenSq;
    t = Math.max(0, Math.min(1, t));
    const closestX = x1 + t * dx;
    const closestY = y1 + t * dy;
    const distSq = (px - closestX) * (px - closestX) + (py - closestY) * (py - closestY);
    return distSq < threshold * threshold;
  }

  private draw(playerX: number, playerY: number): void {
    this.gfx.clear();

    if (this.id === 'zhan_yan_luo') {
      // 斩阎罗：红刃长刀环绕玩家；劈砍时刀身沿目标方向扫过，并留下 3 道残影
      const orbit = this.phase * 0.8 + Math.PI / 4;
      if (this.slashAnimTimer > 0) {
        const p = 1 - this.slashAnimTimer / 0.3;  // 0 → 1
        const sweep = -0.95 + p * 1.9;
        for (let i = 3; i >= 1; i--) {
          this.drawBlade(playerX, playerY, this.slashAngle + sweep - i * 0.14, 64, 0.92, 0.10 * (4 - i));
        }
        this.drawBlade(playerX, playerY, this.slashAngle + sweep, 64, 1.18, 1);
        // 弧线拖尾：把"扫过"的方向补足
        this.gfx.lineStyle(9, COLORS.DANGER, 0.22);
        this.gfx.beginPath();
        this.gfx.arc(playerX, playerY, 64, this.slashAngle + sweep - 0.55, this.slashAngle + sweep, false);
        this.gfx.strokePath();
      } else {
        this.drawBlade(playerX, playerY, orbit, 48, 1.1, 1);
      }
    } else if (this.id === 'bu_gu_po_fa') {
      // 不顾破法之责：银色短棍 + 旋转符文环，横着漂浮在玩家头顶。
      // 棍身与符文环都是烘焙贴图：棍只做法线呼吸位移，环只做整体旋转。
      const cx = playerX;
      const cy = playerY - 35 + Math.sin(this.phase * 2) * 3;
      this.rodSprite?.setPosition(cx, cy);
      this.ringSprite?.setPosition(cx, cy).setRotation(this.phase * 0.9);
    } else if (this.id === 'fu_cang_long') {
      // 缚苍龙：赤金绳索，2 秒一圈；端点带龙首
      const angle = (this.phase * Math.PI) / 2;
      const length = 400;
      const endX = playerX + Math.cos(angle) * length;
      const endY = playerY + Math.sin(angle) * length;
      this.scanLineEnd = { x: endX, y: endY };

      // 外层金光
      this.gfx.lineStyle(14, COLORS.TEXT_GOLD, 0.06);
      this.gfx.lineBetween(playerX, playerY, endX, endY);

      // 金红交替的分段，向尖端收细
      const segments = 24;
      for (let i = 0; i < segments; i++) {
        const t1 = i / segments;
        const t2 = (i + 1) / segments;
        const w = 7 - 3 * t1;
        const color = i % 2 === 0 ? COLORS.TEXT_GOLD : COLORS.DANGER;
        this.gfx.lineStyle(w, color, 0.9);
        this.gfx.beginPath();
        this.gfx.moveTo(playerX + Math.cos(angle) * length * t1, playerY + Math.sin(angle) * length * t1);
        this.gfx.lineTo(playerX + Math.cos(angle) * length * t2, playerY + Math.sin(angle) * length * t2);
        this.gfx.strokePath();
      }

      // 绳索内芯
      this.gfx.lineStyle(2, 0xfff8e1, 0.7);
      this.gfx.lineBetween(playerX, playerY, endX, endY);

      // 余辉拖尾（5 段逐渐淡出）
      for (let trail = 1; trail <= 5; trail++) {
        const trailAngle = angle - trail * 0.1;
        const alpha = 0.16 * (1 - trail / 5);
        this.gfx.lineStyle(4, COLORS.DANGER, alpha);
        this.gfx.beginPath();
        this.gfx.moveTo(playerX, playerY);
        this.gfx.lineTo(playerX + Math.cos(trailAngle) * length, playerY + Math.sin(trailAngle) * length);
        this.gfx.strokePath();
      }

      this.drawDragonHead(endX, endY, angle);

      // 玩家脚下的绳结
      this.gfx.fillStyle(COLORS.DANGER, 0.85);
      this.gfx.fillCircle(playerX, playerY, 5);
      this.gfx.fillStyle(COLORS.TEXT_GOLD, 0.9);
      this.gfx.fillCircle(playerX, playerY, 2.2);
    }
  }

  /** 斩阎罗刀身：以 (px,py) 为圆心，orbitAngle 为位置角画一把弯刃 */
  private drawBlade(
    px: number, py: number, orbitAngle: number,
    radius: number, scale: number, alpha: number,
  ): void {
    const cx = px + Math.cos(orbitAngle) * radius;
    const cy = py + Math.sin(orbitAngle) * radius;
    const dir = orbitAngle + Math.PI / 2;  // 刀尖沿切线
    const cos = Math.cos(dir);
    const sin = Math.sin(dir);
    const P = (fwd: number, side: number) => ({
      x: cx + (cos * fwd - sin * side) * scale,
      y: cy + (sin * fwd + cos * side) * scale,
    });
    const toPts = (arr: { x: number; y: number }[]) => arr.map(p => new Phaser.Geom.Point(p.x, p.y));

    // 刀身：略带弧度的六边形（刀尖向前偏 6）
    const body = [P(-24, -4), P(6, -5.5), P(24, -3), P(36, 6), P(14, 4.5), P(-24, 4)];
    // 外发光（整体前移 3px，读作刀气）
    const glow = body.map(p => ({ x: p.x + Math.cos(dir) * 3, y: p.y + Math.sin(dir) * 3 }));
    this.gfx.fillStyle(COLORS.DANGER, 0.12 * alpha);
    this.gfx.fillPoints(toPts(glow), true);

    // 刀身主色
    this.gfx.fillStyle(0xb71c1c, 0.96 * alpha);
    this.gfx.fillPoints(toPts(body), true);

    // 刀脊（靠刀背一侧压暗）
    const spine = [P(-24, -4), P(6, -5.5), P(24, -3), P(36, 6), P(28, 5), P(4, -1), P(-24, -0.5)];
    this.gfx.fillStyle(0x5d0f0f, 0.9 * alpha);
    this.gfx.fillPoints(toPts(spine), true);

    // 刃口白热
    const e1 = P(6, -5.5);
    const e2 = P(36, 6);
    this.gfx.lineStyle(Math.max(1, 1.6 * scale), 0xffe0d8, 0.9 * alpha);
    this.gfx.lineBetween(e1.x, e1.y, e2.x, e2.y);

    // 护手
    const g1 = P(-24, -9);
    const g2 = P(-24, 9);
    this.gfx.lineStyle(4 * scale, COLORS.TEXT_GOLD, 0.95 * alpha);
    this.gfx.lineBetween(g1.x, g1.y, g2.x, g2.y);

    // 刀柄
    const h1 = P(-38, 0);
    const h2 = P(-24, 0);
    this.gfx.lineStyle(5 * scale, 0x3e2723, alpha);
    this.gfx.lineBetween(h1.x, h1.y, h2.x, h2.y);

    // 刀首
    this.gfx.fillStyle(COLORS.TEXT_GOLD, alpha);
    this.gfx.fillCircle(h1.x, h1.y, 2.6 * scale);

    // 红缨（随时间轻摆）
    const sway = Math.sin(this.phase * 3) * 4;
    const t1 = P(-40, 0);
    const t2 = P(-50, 7 + sway);
    const t3 = P(-47, -6 + sway * 0.6);
    this.gfx.lineStyle(2 * scale, 0xd32f2f, 0.85 * alpha);
    this.gfx.lineBetween(t1.x, t1.y, t2.x, t2.y);
    this.gfx.lineBetween(t1.x, t1.y, t3.x, t3.y);
  }

  /** 缚苍龙龙首 */
  private drawDragonHead(hx: number, hy: number, angle: number): void {
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    const P = (fwd: number, side: number) => ({
      x: hx + cos * fwd - sin * side,
      y: hy + sin * fwd + cos * side,
    });
    const pts = [P(16, 0), P(4, -7), P(-8, -6), P(-6, 0), P(-8, 6), P(4, 7)]
      .map(p => new Phaser.Geom.Point(p.x, p.y));

    this.gfx.fillStyle(0xb71c1c, 1);
    this.gfx.fillPoints(pts, true);
    this.gfx.lineStyle(1.5, COLORS.TEXT_GOLD, 0.9);
    this.gfx.strokePoints(pts, true);

    // 龙角
    const hornA = P(-2, -6);
    const hornB = P(-11, -14);
    this.gfx.lineStyle(2, COLORS.TEXT_GOLD, 0.9);
    this.gfx.lineBetween(hornA.x, hornA.y, hornB.x, hornB.y);

    // 龙眼
    const eye = P(5, -2);
    this.gfx.fillStyle(0xfff8e1, 1);
    this.gfx.fillCircle(eye.x, eye.y, 1.8);
  }

  destroy(fromScene?: boolean): void {
    this.gfx.destroy();
    this.rodSprite?.destroy();
    this.ringSprite?.destroy();
    super.destroy(fromScene);
  }
}
