/**
 * DarkDoorFx —— 巨门化暗的专属表现：「暗门」+「暗爆」。
 *
 * 为什么单独一个模块：这个法术的效果是**具象物件**（一扇门），
 * 而其余法术全是元素符文阵（`playElementCast`）。两者的美术语言完全不同：
 *   · 五行法术 = 亮色符文 + 元素色粒子，读作「施法」；
 *   · 巨门化暗 = 墨黑门扉 + 暗金门钉 + 冷灰裂隙，读作「化气为暗」。
 * 放进 SpellFx 会把两套语言混在一个文件里，所以在这里单开一份。
 *
 * 三张纹理各烘一次（`bakeCanvasTexture`：需要真渐变，`bakeArt` 的
 * `generateTexture` 走 Canvas 路径会把 `fillGradientStyle` 静默丢掉）：
 *   · door  —— 96×164 的门扉，2× 超采样；
 *   · mist  —— 128×128 的软雾（暗雾团与地面残渍共用）；
 *   · crack —— 512×512 的放射裂隙。
 * 运行时只做 position / scale / alpha，不再逐帧重绘（冲击波环除外：
 * 它要按进度改半径，一次特效约 18 帧，成本可忽略）。
 */
import Phaser from 'phaser';
import { bakeCanvasTexture } from '../utils/artCache';
import { cssColor } from '../utils/canvas';
import { WORLD_DEPTH } from '../utils/depth';
import type { EmitParticle } from './SpellFx';

export interface DarkDoorHost {
  scene: Phaser.Scene;
  add: Phaser.GameObjects.GameObjectFactory;
  tweens: Phaser.Tweens.TweenManager;
  time: Phaser.Time.Clock;
  emitParticle: EmitParticle;
}

/** 门扉设计尺寸（容器中心对齐目标点） */
const DOOR_W = 96;
const DOOR_H = 164;
/** 门扉超采样倍率：手机上 RENDER_SCALE = 2，2× 才不发虚 */
const DOOR_SS = 2;

/** 暗金（门钉 / 门缝 / 裂隙内芯），刻意不用五行色 */
const DARK_GOLD = 0xa8843c;
/** 冷灰（缝隙透出的光），比五行水色更闷 */
const COLD_GREY = 0x9fb6c4;

const doorKey = 'fx/dark-door';
const mistKey = 'fx/dark-mist';
const crackKey = 'fx/dark-crack';
const flashKey = 'fx/dark-flash';

function doorTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, doorKey, DOOR_W * DOOR_SS, DOOR_H * DOOR_SS, (ctx) => {
    const w = DOOR_W;
    const h = DOOR_H;
    ctx.scale(DOOR_SS, DOOR_SS);

    // ---- 门洞路径：顶部半圆拱 + 直边 ----
    const arch = w * 0.42;
    const top = h * 0.10;
    const left = w * 0.08;
    const right = w * 0.92;
    const bottom = h * 0.95;
    const archCx = w / 2;
    const archCy = top + arch;

    const doorPath = () => {
      ctx.beginPath();
      ctx.moveTo(left, bottom);
      ctx.lineTo(left, archCy);
      ctx.arc(archCx, archCy, arch, Math.PI, 0);
      ctx.lineTo(right, bottom);
      ctx.closePath();
    };

    // ---- 投影：整扇门往右下压一层 ----
    ctx.save();
    ctx.translate(2.5, 3.5);
    doorPath();
    ctx.fillStyle = 'rgba(0,0,0,0.38)';
    ctx.fill();
    ctx.restore();

    // ---- 门洞：上深下浅的纵向渐变（越靠下越像“有东西要出来”） ----
    doorPath();
    const grad = ctx.createLinearGradient(0, top, 0, bottom);
    grad.addColorStop(0, '#040507');
    grad.addColorStop(0.55, '#0a0d10');
    grad.addColorStop(1, '#161a1e');
    ctx.fillStyle = grad;
    ctx.fill();

    // ---- 门内暗雾：贴在门洞下半，clip 住不外溢 ----
    ctx.save();
    doorPath();
    ctx.clip();
    const fog = ctx.createRadialGradient(w / 2, h * 0.72, 2, w / 2, h * 0.72, arch * 1.35);
    fog.addColorStop(0, 'rgba(150,172,190,0.13)');
    fog.addColorStop(0.55, 'rgba(120,140,160,0.05)');
    fog.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = fog;
    ctx.fillRect(0, 0, w, h);
    // 门扇体积：左扇迎光、右扇背光，两片门板因此不再是一整块平板
    const liteL = ctx.createLinearGradient(left, 0, w / 2, 0);
    liteL.addColorStop(0, 'rgba(150,175,195,0.10)');
    liteL.addColorStop(1, 'rgba(150,175,195,0)');
    ctx.fillStyle = liteL;
    ctx.fillRect(left, top, w / 2 - left, bottom - top);
    const liteR = ctx.createLinearGradient(w / 2, 0, right, 0);
    liteR.addColorStop(0, 'rgba(0,0,0,0.30)');
    liteR.addColorStop(1, 'rgba(0,0,0,0.05)');
    ctx.fillStyle = liteR;
    ctx.fillRect(w / 2, top, right - w / 2, bottom - top);
    // 极淡竖纹：只有凑近看才读得出来，远看只是“有质感”
    ctx.globalAlpha = 0.10;
    ctx.strokeStyle = 'rgba(160,180,200,0.5)';
    ctx.lineWidth = 0.6;
    for (const vx of [w * 0.17, w * 0.28, w * 0.40, w * 0.60, w * 0.72, w * 0.83]) {
      ctx.beginPath();
      ctx.moveTo(vx, top + 10);
      ctx.lineTo(vx, bottom - 4);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.restore();

    // ---- 门框：外墨线 + 内暗金细线 ----
    doorPath();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(8,10,14,0.95)';
    ctx.stroke();
    doorPath();
    ctx.lineWidth = 1.4;
    ctx.strokeStyle = cssColor(DARK_GOLD, 0.8);
    ctx.stroke();

    // ---- 门楣横梁 ----
    const beamY = top + 1;
    ctx.fillStyle = '#1b1d24';
    ctx.fillRect(left - 1, beamY, w * 0.88 + 2, 7);
    ctx.fillStyle = 'rgba(120,124,140,0.35)';
    ctx.fillRect(left - 1, beamY, w * 0.88 + 2, 1.6);
    ctx.fillStyle = cssColor(DARK_GOLD, 0.55);
    ctx.fillRect(left - 1, beamY + 5.4, w * 0.88 + 2, 1);

    // ---- 门簪：门楣两端的小方块 ----
    for (const px of [left - 4, right + 1]) {
      ctx.fillStyle = '#22242c';
      ctx.fillRect(px, beamY - 2.5, 8, 9);
      ctx.strokeStyle = cssColor(DARK_GOLD, 0.7);
      ctx.lineWidth = 1;
      ctx.strokeRect(px + 0.5, beamY - 2, 7, 8);
    }

    // ---- 门钉：左右门扇各 2 列 × 3 行 ----
    const nail = (cx: number, cy: number) => {
      ctx.beginPath();
      ctx.arc(cx, cy, 1.7, 0, Math.PI * 2);
      ctx.fillStyle = cssColor(DARK_GOLD, 0.5);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(cx - 0.4, cy - 0.5, 0.7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,235,180,0.35)';
      ctx.fill();
    };
    for (let row = 0; row < 3; row++) {
      const cy = h * (0.34 + row * 0.18);
      nail(w * 0.24, cy);
      nail(w * 0.37, cy);
      nail(w * 0.63, cy);
      nail(w * 0.76, cy);
    }

    // ---- 门缝：一道黑缝 + 缝里的冷光 ----
    ctx.fillStyle = 'rgba(2,3,5,0.95)';
    ctx.fillRect(w / 2 - 1.6, top + 6, 3.2, bottom - top - 8);
    const seam = ctx.createLinearGradient(0, top + 6, 0, bottom);
    seam.addColorStop(0, cssColor(COLD_GREY, 0.25));
    seam.addColorStop(0.6, cssColor(COLD_GREY, 0.8));
    seam.addColorStop(1, cssColor(COLD_GREY, 0.3));
    ctx.fillStyle = seam;
    ctx.fillRect(w / 2 - 0.7, top + 7, 1.5, bottom - top - 10);

    // ---- 门环：左右各一枚铜环（先画环再压一道高光） ----
    for (const cx of [w * 0.31, w * 0.69]) {
      const cy = h * 0.66;
      ctx.beginPath();
      ctx.arc(cx, cy, 5.4, 0, Math.PI * 2);
      ctx.lineWidth = 2.2;
      ctx.strokeStyle = cssColor(0x9c7a3a, 0.9);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(cx - 0.8, cy - 0.8, 4.2, Math.PI * 1.05, Math.PI * 1.6);
      ctx.lineWidth = 0.9;
      ctx.strokeStyle = 'rgba(255,235,180,0.55)';
      ctx.stroke();
    }

    // ---- 门基：底部石鼓 ----
    ctx.fillStyle = '#14161c';
    ctx.fillRect(left - 4, bottom - 2, right - left + 8, 6);
    ctx.fillStyle = 'rgba(120,124,140,0.22)';
    ctx.fillRect(left - 4, bottom - 2, right - left + 8, 1.2);
  });
}

function mistTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, mistKey, 128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(24,19,30,0.82)');
    g.addColorStop(0.45, 'rgba(18,15,24,0.52)');
    g.addColorStop(0.78, 'rgba(12,10,18,0.20)');
    g.addColorStop(1, 'rgba(8,6,12,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
}

function crackTexture(scene: Phaser.Scene): string {
  const S = 512;
  return bakeCanvasTexture(scene, crackKey, S, S, (ctx) => {
    const c = S / 2;
    // 8 条：4 长 + 4 短。数量与长度都往下压 —— 16 条等长放射线读起来像蜘蛛网，
    // 不像「地面被撞开」。固定角度表保证每次热更后纹理一致。
    const spokes = [
      { a: 0.15, len: 152, wide: true },
      { a: 0.86, len: 128, wide: true },
      { a: 1.62, len: 146, wide: true },
      { a: 2.42, len: 118, wide: false },
      { a: 3.18, len: 156, wide: true },
      { a: 3.86, len: 104, wide: false },
      { a: 4.62, len: 132, wide: false },
      { a: 5.42, len: 96, wide: false },
    ];
    ctx.lineCap = 'round';
    for (let i = 0; i < spokes.length; i++) {
      const { a, len, wide } = spokes[i];
      // 起点离开圆心：从一点长出 8 条线是「树根」，从中心留空才像「炸开」
      const r0 = 18;
      const pts: [number, number][] = [[c + Math.cos(a) * r0, c + Math.sin(a) * r0]];
      const segs = 2;
      for (let s = 1; s <= segs; s++) {
        const t = s / segs;
        const jitter = ((i * 7 + s * 11) % 9 - 4) * 3.4;
        pts.push([
          c + Math.cos(a) * (r0 + (len - r0) * t) + Math.cos(a + Math.PI / 2) * jitter,
          c + Math.sin(a) * (r0 + (len - r0) * t) + Math.sin(a + Math.PI / 2) * jitter,
        ]);
      }
      const stroke = (width: number, style: string) => {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (const p of pts.slice(1)) ctx.lineTo(p[0], p[1]);
        ctx.lineWidth = width;
        ctx.strokeStyle = style;
        ctx.stroke();
      };
      stroke(wide ? 5.5 : 3.8, 'rgba(5,5,8,0.9)');
      stroke(wide ? 1.8 : 1.2, cssColor(DARK_GOLD, wide ? 0.8 : 0.55));
      // 只有长纹在末端分一次叉，短纹保持干净
      if (wide) {
        const tip = pts[pts.length - 1];
        const dd = i % 2 === 0 ? 0.58 : -0.62;
        const fx = tip[0] + Math.cos(a + dd) * 30;
        const fy = tip[1] + Math.sin(a + dd) * 30;
        ctx.beginPath();
        ctx.moveTo(tip[0], tip[1]);
        ctx.lineTo(fx, fy);
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = 'rgba(5,5,8,0.8)';
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(tip[0], tip[1]);
        ctx.lineTo(fx, fy);
        ctx.lineWidth = 0.9;
        ctx.strokeStyle = cssColor(DARK_GOLD, 0.45);
        ctx.stroke();
      }
    }
  });
}

function flashTexture(scene: Phaser.Scene): string {
  return bakeCanvasTexture(scene, flashKey, 64, 64, (ctx) => {
    const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 31);
    g.addColorStop(0, 'rgba(228,238,246,0.95)');
    g.addColorStop(0.4, 'rgba(180,200,215,0.45)');
    g.addColorStop(1, 'rgba(140,160,180,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 64, 64);
  });
}

/**
 * 立起一扇暗门，1 秒后塌缩并回调（回调里做伤害结算）。
 *
 * 时序与旧实现一致（1000 ms），只换表现：旧版是 40×80 的黑方块 + 青描边，
 * 读起来像一块占位矩形，和五行法术的精细程度不在一个量级。
 */
export function playDarkDoor(
  host: DarkDoorHost,
  x: number, y: number,
  onCollapse: () => void,
): void {
  const { scene, add, tweens } = host;
  const root = add.container(x, y).setDepth(WORLD_DEPTH.FX);
  const door = add.image(0, 0, doorTexture(scene))
    .setOrigin(0.5, 0.5)
    // 纹理是 2× 超采样（192×328），显示尺寸按设计值压回来；
    // 容器的 scale 只负责弹出，两者是相乘关系，不是两次「尺寸来源」
    .setDisplaySize(DOOR_W, DOOR_H);
  root.add(door);
  // 只做「从地缝里长出来」：先压扁再回弹，容器是唯一的缩放来源
  root.setScale(1, 0.55).setAlpha(0);
  tweens.add({
    targets: root, scaleX: 1, scaleY: 1.06, alpha: 1,
    duration: 160, ease: 'Back.easeOut',
    onComplete: () => {
      tweens.add({ targets: root, scaleY: 1, duration: 90, ease: 'Sine.easeInOut' });
    },
  });
  // 微幅横向抖动：门在「被里面的东西撞」这件事上给一点暗示
  const jitter = tweens.add({
    targets: root, x: x + 1.4, duration: 90,
    yoyo: true, repeat: -1, ease: 'Sine.easeInOut',
  });

  host.time.delayedCall(1000, () => {
    jitter.stop();
    tweens.add({
      targets: root, scaleX: 0.8, scaleY: 1.16, alpha: 0, duration: 90, ease: 'Sine.easeIn',
      onComplete: () => {
        root.destroy();
        onCollapse();
      },
    });
  });
}

/** 暗爆：冲击波 + 裂隙 + 暗雾 + 反相闪 + 地面残渍 + 粒子。 */
export function burstDark(
  host: DarkDoorHost,
  x: number, y: number, radius: number,
): void {
  const { scene, add, tweens } = host;

  // 1) 冲击波：双层细环（外墨、内暗金），按进度改半径
  const ring = add.graphics().setDepth(WORLD_DEPTH.FX_TOP);
  const prog = { t: 0 };
  tweens.add({
    targets: prog, t: 1, duration: 380, ease: 'Cubic.easeOut',
    onUpdate: () => {
      // 只扩到 0.62R：铺满整个伤害半径会像「画了一个圈」，而不是冲击波
      const r = 12 + (radius * 0.62 - 12) * prog.t;
      const fade = 1 - prog.t;
      ring.clear();
      ring.lineStyle(2, 0x05060a, fade * 0.72);
      ring.strokeCircle(x, y, r);
      ring.lineStyle(1.1, DARK_GOLD, fade * 0.6);
      ring.strokeCircle(x, y, r * 0.92);
    },
    onComplete: () => ring.destroy(),
  });

  // 2) 裂隙：从中心炸开，先快后慢
  const crack = add.image(x, y, crackTexture(scene))
    .setDepth(WORLD_DEPTH.FX_TOP).setScale(0.3).setAlpha(1);
  tweens.add({
    targets: crack, scale: radius / 300, alpha: 0, duration: 380, ease: 'Cubic.easeOut',
    onComplete: () => crack.destroy(),
  });

  // 3) 暗雾团：被“吸”出去的黑气，不是向外飞的火星
  // 8 团而不是 10 团：叠在中心会糊成一块实心黑饼，把裂隙和冲击波全吞掉
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + (i % 3) * 0.19;
    const d = radius * (0.36 + ((i * 37) % 100) / 100 * 0.55);
    const m = add.image(x + Math.cos(a) * 22, y + Math.sin(a) * 22, mistTexture(scene))
      .setDepth(WORLD_DEPTH.FX)
      .setScale(0.62 + (i % 4) * 0.14)
      .setAlpha(0.26 + (i % 3) * 0.07);
    tweens.add({
      targets: m, x: x + Math.cos(a) * d, y: y + Math.sin(a) * d,
      scale: 1.55 + (i % 5) * 0.2, alpha: 0, duration: 400 + (i % 4) * 60,
      ease: 'Cubic.easeOut', onComplete: () => m.destroy(),
    });
  }

  // 4) 反相闪：暗到极致的下一步是“白一下”，比纯黑爆更抓眼
  const flash = add.image(x, y, flashTexture(scene))
    .setDepth(WORLD_DEPTH.FX_TOP).setScale(0.55).setAlpha(0.8);
  tweens.add({
    targets: flash, scale: 1.7, alpha: 0, duration: 140,
    onComplete: () => flash.destroy(),
  });

  // 5) 地面残渍：化气为暗留下的墨渍，比雾团慢一倍淡出
  const stain = add.image(x, y, mistTexture(scene))
    .setDepth(WORLD_DEPTH.FX)
    .setScale(Math.max(1, radius / 74))
    .setAlpha(0.14);
  tweens.add({ targets: stain, alpha: 0, duration: 1100, onComplete: () => stain.destroy() });

  // 6) 暗金 / 墨色粒子（各半，避开五行色）
  for (let i = 0; i < 16; i++) {
    const a = Math.random() * Math.PI * 2;
    const sp = 40 + Math.random() * 120;
    host.emitParticle(
      x, y, Math.cos(a) * sp, Math.sin(a) * sp,
      i % 3 === 0 ? DARK_GOLD : 0x2a2130,
      0.5, 1.2, false,
    );
  }
}
