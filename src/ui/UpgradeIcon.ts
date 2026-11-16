/**
 * 升级 / 商品图标库
 *
 * 此前 `GameScene.drawUpgradeIcon` 用一套 fillRect/fillTriangle 现画，
 * 问题有三个：
 *   1. 每个图标都是一次性 Graphics，卡片与商店各画一遍，图形语言不统一；
 *   2. 「磁吸之力」是三个红矩形、「铜筋铁骨」是紫色几何块，缩到 40px 以下读不出含义；
 *   3. 商店行根本没有图标位。
 *
 * 这里改为「烘焙纹理 + 全局缓存」：每类图标只画一次，卡片与商店行共用同一张图，
 * 五行法术直接复用 `Glyphs` 的纹样（按元素 tint），保证三处视觉一致。
 *
 * 画布 64px、内容控制在 ±19 内、使用时缩到 28~56px，边缘比小尺寸直接绘制干净。
 */
import Phaser from 'phaser';
import { COLORS } from '../utils/colors';
import { ELEMENT_COLORS, Element } from '../systems/ElementSystem';
import { bakeArt } from '../utils/artCache';
import { glyphTexture, toGlyphKind } from './Glyphs';

const CANVAS = 64;

export interface UpgradeIconRef {
  tex: string;
  /** 需要 tint 的纹理（五行纹样）才给值 */
  tint?: number;
}

/**
 * id 前缀兜底：只在拿不到 `SpellDef` 时使用。
 * 正常卡片路径由 `upgradeIcon` 优先读 `effect.unlockSpell.element`。
 */
function elementOf(id: string): Element | null {
  const m = id.match(/^(?:spell|shop)_(metal|wood|water|fire|earth)/);
  return m ? (m[1] as Element) : null;
}

type Variant =
  | 'dmg' | 'spd' | 'proj' | 'pierce' | 'aura' | 'hp' | 'regen' | 'move'
  | 'pickup' | 'xp' | 'def' | 'elem'
  | 'unlock_chain' | 'unlock_storm' | 'unlock_shield'
  | 'generic';

/** 前缀 → 图标。顺序敏感：先用长前缀，避免 hp 抢先吃掉别的 id */
const PREFIX_VARIANTS: [string, Variant][] = [
  ['regen', 'regen'], ['dmg', 'dmg'], ['spd', 'spd'], ['proj', 'proj'],
  ['pierce', 'pierce'], ['aura', 'aura'], ['hp', 'hp'], ['move', 'move'],
  ['pickup', 'pickup'], ['xp', 'xp'], ['def', 'def'],
];

function variantOf(id: string): Variant {
  if (id === 'elem_reduction') return 'elem';
  if (id === 'unlock_chain') return 'unlock_chain';
  if (id === 'unlock_storm') return 'unlock_storm';
  if (id === 'unlock_shield') return 'unlock_shield';
  for (const [p, v] of PREFIX_VARIANTS) {
    if (id.startsWith(p)) return v;
  }
  return 'generic';
}

function drawIcon(g: Phaser.GameObjects.Graphics, variant: Variant, cx: number, cy: number): void {
  // 统一底盘：淡白圆 + 细描边，让任何图标在深色卡片上都有「载体」
  g.fillStyle(COLORS.WHITE, 0.1);
  g.fillCircle(cx, cy, 28);
  g.lineStyle(2, COLORS.WHITE, 0.26);
  g.strokeCircle(cx, cy, 28);

  const P = (dx: number, dy: number) => new Phaser.Geom.Point(cx + dx, cy + dy);

  switch (variant) {
    case 'dmg': {
      // 雷霆万钧：折线闪电 + 白亮芯
      const bolt = (s: number): Phaser.Geom.Point[] => [
        P(4 * s, -19 * s), P(-10 * s, 2 * s), P(-1 * s, 2 * s),
        P(-4 * s, 19 * s), P(11 * s, -3 * s), P(2 * s, -3 * s),
      ];
      g.fillStyle(0x4a3300, 0.4);
      g.fillPoints(bolt(1.18).map(p => new Phaser.Geom.Point(p.x, p.y + 2)), true);
      g.fillStyle(COLORS.LIGHTNING, 1);
      g.fillPoints(bolt(1), true);
      g.fillStyle(COLORS.WHITE, 0.9);
      g.fillPoints(bolt(0.52).map(p => new Phaser.Geom.Point(p.x + 1, p.y)), true);
      break;
    }
    case 'spd': {
      // 电光石火：三层朝右的尖角 + 两道速度尾线
      g.lineStyle(2.4, COLORS.PLAYER, 0.45);
      g.beginPath(); g.moveTo(cx - 19, cy - 5); g.lineTo(cx - 6, cy - 5); g.strokePath();
      g.beginPath(); g.moveTo(cx - 19, cy + 5); g.lineTo(cx - 6, cy + 5); g.strokePath();
      g.lineStyle(3.4, COLORS.PLAYER, 0.95);
      for (const [ox, s] of [[-9, 0.8], [1, 1], [11, 0.72]] as [number, number][]) {
        g.beginPath();
        g.moveTo(cx + ox - 7 * s, cy - 11 * s);
        g.lineTo(cx + ox + 6 * s, cy);
        g.lineTo(cx + ox - 7 * s, cy + 11 * s);
        g.strokePath();
      }
      break;
    }
    case 'proj': {
      // 磁暴分流：一枚主弹 + 两侧分流弹
      g.lineStyle(2, COLORS.PLAYER, 0.5);
      g.beginPath(); g.moveTo(cx, cy + 16); g.lineTo(cx - 15, cy - 4); g.strokePath();
      g.beginPath(); g.moveTo(cx, cy + 16); g.lineTo(cx + 15, cy - 4); g.strokePath();
      g.beginPath(); g.moveTo(cx, cy + 16); g.lineTo(cx, cy - 9); g.strokePath();
      const orb = (x: number, y: number, r: number): void => {
        g.fillStyle(COLORS.PLAYER_GLOW, 0.35); g.fillCircle(x, y, r + 3);
        g.fillStyle(COLORS.PLAYER, 1); g.fillCircle(x, y, r);
        g.fillStyle(COLORS.WHITE, 0.85); g.fillCircle(x - r * 0.3, y - r * 0.35, r * 0.35);
      };
      orb(cx - 15, cy - 6, 5);
      orb(cx + 15, cy - 6, 5);
      orb(cx, cy - 12, 6.4);
      break;
    }
    case 'pierce': {
      // 穿透：长箭 + 贯穿虚线
      g.lineStyle(2, COLORS.PLAYER, 0.45);
      g.beginPath(); g.moveTo(cx - 20, cy + 12); g.lineTo(cx + 16, cy + 12); g.strokePath();
      g.fillStyle(COLORS.PLAYER, 1);
      g.fillPoints([P(16, 0), P(-6, -9), P(-2, 0), P(-6, 9)], true);
      g.fillStyle(COLORS.PLAYER, 0.8);
      g.fillRect(cx - 18, cy - 2.6, 13, 5.2);
      g.fillRect(cx - 21, cy - 1.6, 5, 3.2);
      g.fillStyle(COLORS.WHITE, 0.75);
      g.fillPoints([P(11, 0), P(-2, -4.4), P(0, 0), P(-2, 4.4)], true);
      break;
    }
    case 'aura': {
      // 磁场扩张：三层同心环 + 四点磁场极
      g.lineStyle(2.2, COLORS.MAGNETIC_GLOW, 0.95);
      g.strokeCircle(cx, cy, 18);
      g.lineStyle(2.2, COLORS.MAGNETIC_GLOW, 0.7);
      g.strokeCircle(cx, cy, 12);
      g.lineStyle(2.4, COLORS.MAGNETIC_GLOW, 0.95);
      g.strokeCircle(cx, cy, 6);
      g.fillStyle(COLORS.MAGNETIC_GLOW, 0.95);
      for (const [dx, dy] of [[0, -18], [18, 0], [0, 18], [-18, 0]] as [number, number][]) {
        g.fillCircle(cx + dx, cy + dy, 2.6);
      }
      g.fillStyle(COLORS.WHITE, 0.9);
      g.fillCircle(cx, cy, 2.4);
      break;
    }
    case 'hp': {
      // 铜皮铁骨：心形 + 左上高光
      g.fillStyle(COLORS.DANGER, 1);
      g.fillCircle(cx - 7, cy - 5, 8.4);
      g.fillCircle(cx + 7, cy - 5, 8.4);
      g.fillTriangle(cx - 15, cy - 2, cx + 15, cy - 2, cx, cy + 17);
      g.fillStyle(COLORS.WHITE, 0.42);
      g.fillEllipse(cx - 7, cy - 8, 6.5, 4);
      break;
    }
    case 'regen': {
      // 生生不息：绿十字 + 柔光
      g.fillStyle(COLORS.GREEN, 0.22);
      g.fillCircle(cx, cy, 19);
      g.fillStyle(COLORS.GREEN, 1);
      g.fillRoundedRect(cx - 4.6, cy - 16, 9.2, 32, 4);
      g.fillRoundedRect(cx - 16, cy - 4.6, 32, 9.2, 4);
      g.fillStyle(COLORS.WHITE, 0.35);
      g.fillRoundedRect(cx - 2.4, cy - 13, 4.8, 12, 2.4);
      break;
    }
    case 'move': {
      // 御风而行：三道收尾渐细的风纹
      g.lineStyle(3.6, COLORS.PLAYER, 0.95);
      g.beginPath(); g.moveTo(cx - 16, cy - 9); g.lineTo(cx + 12, cy - 9); g.strokePath();
      g.lineStyle(3.6, COLORS.PLAYER, 0.7);
      g.beginPath(); g.moveTo(cx - 12, cy); g.lineTo(cx + 17, cy); g.strokePath();
      g.lineStyle(3.6, COLORS.PLAYER, 0.45);
      g.beginPath(); g.moveTo(cx - 16, cy + 9); g.lineTo(cx + 8, cy + 9); g.strokePath();
      // 尾端小勾，读作"风"
      g.lineStyle(2.4, COLORS.PLAYER_GLOW, 0.85);
      g.beginPath(); g.moveTo(cx + 12, cy - 9); g.lineTo(cx + 17, cy - 13); g.strokePath();
      g.beginPath(); g.moveTo(cx + 8, cy + 9); g.lineTo(cx + 13, cy + 13); g.strokePath();
      break;
    }
    case 'pickup': {
      // 磁吸之力：马蹄形磁铁（红身 + 白极靴），不再是三个红方块
      g.lineStyle(7, COLORS.DANGER, 1);
      g.beginPath();
      g.arc(cx, cy + 2, 11.5, Math.PI, Math.PI * 2, false);
      g.strokePath();
      g.fillStyle(COLORS.DANGER, 1);
      g.fillRect(cx - 15, cy + 2, 7, 12);
      g.fillRect(cx + 8, cy + 2, 7, 12);
      g.fillStyle(COLORS.WHITE, 0.95);
      g.fillRect(cx - 15, cy + 14, 7, 5);
      g.fillRect(cx + 8, cy + 14, 7, 5);
      // 磁场线
      g.lineStyle(1.6, COLORS.WHITE, 0.45);
      g.beginPath(); g.arc(cx, cy - 1, 17, Math.PI * 1.15, Math.PI * 1.85, false); g.strokePath();
      break;
    }
    case 'xp': {
      // 悟道通明：切面灵石
      g.fillStyle(COLORS.GEM, 1);
      g.fillPoints([P(0, -17), P(13, -4), P(0, 18), P(-13, -4)], true);
      g.fillStyle(COLORS.WHITE, 0.45);
      g.fillPoints([P(0, -17), P(13, -4), P(0, -2), P(-13, -4)], true);
      g.fillStyle(COLORS.BLACK, 0.22);
      g.fillPoints([P(0, -2), P(13, -4), P(0, 18)], true);
      g.lineStyle(1.4, COLORS.WHITE, 0.55);
      g.beginPath(); g.moveTo(cx - 13, cy - 4); g.lineTo(cx + 13, cy - 4); g.strokePath();
      break;
    }
    case 'def': {
      // 铜筋铁骨：钢盾 + 铆钉 + 中脊
      const shield: Phaser.Geom.Point[] = [
        P(0, -18), P(16, -11), P(16, 3), P(0, 19), P(-16, 3), P(-16, -11),
      ];
      g.fillStyle(COLORS.ENEMY_WOLF, 1);
      g.fillPoints(shield, true);
      g.fillStyle(0x546e7a, 1);
      g.fillPoints([P(0, -18), P(16, -11), P(16, 3), P(0, 19)], true);
      g.fillStyle(0xcfd8dc, 0.95);
      g.fillRect(cx - 1.8, cy - 14, 3.6, 26);
      g.fillPoints([P(0, -18), P(7, -14.5), P(0, -11), P(-7, -14.5)], true);
      // 铆钉
      g.fillStyle(COLORS.BG_DARK, 0.6);
      for (const [dx, dy] of [[-12, -6], [12, -6], [-11, 4], [11, 4]] as [number, number][]) {
        g.fillCircle(cx + dx, cy + dy, 1.9);
      }
      g.lineStyle(1.8, COLORS.WHITE, 0.35);
      g.strokePoints(shield, true, true);
      break;
    }
    case 'elem': {
      // 五行护身：五色点环 + 内圈
      const cols = [
        ELEMENT_COLORS.metal, ELEMENT_COLORS.wood, ELEMENT_COLORS.water,
        ELEMENT_COLORS.fire, ELEMENT_COLORS.earth,
      ];
      g.lineStyle(1.8, COLORS.WHITE, 0.35);
      g.strokeCircle(cx, cy, 12);
      cols.forEach((c, i) => {
        const a = -Math.PI / 2 + (i / cols.length) * Math.PI * 2;
        const px = cx + Math.cos(a) * 16;
        const py = cy + Math.sin(a) * 16;
        g.fillStyle(c, 0.28); g.fillCircle(px, py, 5.4);
        g.fillStyle(c, 1); g.fillCircle(px, py, 3.6);
      });
      g.fillStyle(COLORS.WHITE, 0.85);
      g.fillCircle(cx, cy, 3);
      break;
    }
    case 'unlock_chain': {
      // 链雷：两环相扣 + 中间闪电
      g.lineStyle(2.8, COLORS.MAGNETIC_GLOW, 0.95);
      g.strokeCircle(cx - 7, cy, 9);
      g.strokeCircle(cx + 7, cy, 9);
      g.fillStyle(COLORS.LIGHTNING, 1);
      g.fillPoints([P(2, -9), P(-5, 1), P(-1, 1), P(-3, 9), P(4, -1), P(0, -1)], true);
      break;
    }
    case 'unlock_storm': {
      // 磁暴：三旋臂
      g.lineStyle(2.6, COLORS.MAGNETIC_GLOW, 0.95);
      for (let arm = 0; arm < 3; arm++) {
        g.beginPath();
        for (let t = 0; t <= 1.001; t += 0.05) {
          const a = arm * (Math.PI * 2 / 3) + t * Math.PI * 2.1;
          const r = 3 + t * 15;
          const px = cx + Math.cos(a) * r;
          const py = cy + Math.sin(a) * r;
          if (t === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.strokePath();
      }
      g.fillStyle(COLORS.WHITE, 0.9);
      g.fillCircle(cx, cy, 3.2);
      break;
    }
    case 'unlock_shield': {
      // 磁场护体：盾 + 磁场符
      const shield: Phaser.Geom.Point[] = [
        P(0, -18), P(15, -10), P(15, 4), P(0, 19), P(-15, 4), P(-15, -10),
      ];
      g.fillStyle(COLORS.PLAYER, 0.22);
      g.fillPoints(shield, true);
      g.lineStyle(2.4, COLORS.PLAYER, 0.95);
      g.strokePoints(shield, true, true);
      g.lineStyle(1.8, COLORS.PLAYER_GLOW, 0.85);
      g.strokeCircle(cx, cy - 1, 6);
      g.beginPath(); g.moveTo(cx, cy - 7); g.lineTo(cx, cy + 5); g.strokePath();
      break;
    }
    default: {
      // 兜底：宝珠
      g.fillStyle(COLORS.WHITE, 0.24); g.fillCircle(cx, cy, 8);
      g.lineStyle(2.6, COLORS.WHITE, 0.95); g.strokeCircle(cx, cy, 11);
      g.fillStyle(COLORS.WHITE, 0.95); g.fillCircle(cx, cy, 3.4);
      break;
    }
  }
}

/**
 * 取某条升级项对应的图标。
 * 五行法术 / 坊市法术直接复用纹样（白图 + 元素色 tint），其余按变体烘焙上色。
 * 法术的五行必须读 `effect.unlockSpell.element`：id 前缀是历史命名，改过五行的
 * 法术（引雷印 / 回旋炎波 / 剑灵随行）用它会把图标染回旧属性。
 */
export function upgradeIcon(
  scene: Phaser.Scene,
  upg: { id: string; effect?: { unlockSpell?: { element: Element } } },
): UpgradeIconRef {
  const el = upg.effect?.unlockSpell?.element ?? elementOf(upg.id);
  if (el) {
    return { tex: glyphTexture(scene, toGlyphKind(el)), tint: ELEMENT_COLORS[el] };
  }
  const variant = variantOf(upg.id);
  const tex = bakeArt(scene, `upg/${variant}`, CANVAS,
    (g, cx, cy) => drawIcon(g, variant, cx, cy));
  return { tex };
}
