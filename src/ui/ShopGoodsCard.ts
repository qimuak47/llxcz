/**
 * 坊市货牌（方案 A ·「碑市」）。
 *
 * 普通坊市的在售法术用这套专门的货牌呈现：
 *   · 五行徽记（元素色切角小方章） + 品阶 / 已修习
 *   · 元素色光环图标井
 *   · 名称 + 描述
 *   · 底部金色「8 灵钱」购买键；灵钱不足时整键置灰并注明差额
 *   · 桌面为竖卡（三列），手机保持横向行卡（1 列 × 3 行）
 *
 * 不改动三选一 / 天劫馈赠共用的 createCineCard / createUpgradeRow：
 * 那些弹层打的是「境界突破」的语义，不是「买货」。
 */
import Phaser from 'phaser';
import type { Upgrade, PlayerStats } from '../systems/UpgradeSystem';
import { buildGainPreview } from '../systems/BuildPreview';
import { Element, ELEMENT_COLORS } from '../systems/ElementSystem';
import { upgradeIcon } from './UpgradeIcon';
import { rarityLabel, rarityTextColor, stackRatioText, cardRuleLabel, shopMetaLabel } from './UpgradeTier';
import { drawCapacityRing } from './CapacityRing';
import { wrapByChars, COIN_NAME } from '../utils/format';
import { bakeCanvasTexture } from '../utils/artCache';
import { RENDER_SCALE } from '../utils/render';
import { UI_DEPTH } from '../utils/depth';
import {
  createSteleBackdrop, SteleBackdrop, STELE_TEXT_SHADOW, CINE, cineRarityColor,
} from './CinematicCard';
import { coinTexture } from './ShopPanel';
import { FONT_SERIF, FONT_SANS } from './LacquerStyle';
import { emblemTexture } from '../entities/ElementEmblem';

const SANS = FONT_SANS;
const GOLD = 0xc9a86a;
const GOLD_BRIGHT = 0xf0d49a;

export interface ShopGoodsCardConfig {
  x: number;
  y: number;
  w: number;
  h: number;
  upg: Upgrade;
  taken?: number;
  /** 玩家当前属性（传入后桌面货牌显示「当前 → 选后」增益对比行） */
  stats?: PlayerStats;
  index?: number;
  portrait: boolean;
  /** 当前售价（灵钱） */
  price: number;
  /** 玩家当前灵钱 */
  coin: number;
  depth?: number;
}

/** 品阶墨底切角小牌：与三选一卡同款深色底，避免品阶字直接裸压石纹 */
function createShopTierPill(
  scene: Phaser.Scene, label: string, borderColor: number, rarity: Upgrade['rarity'], fontSize = 12,
): { box: Phaser.GameObjects.Container; w: number } {
  const color = rarityTextColor({ rarity });
  const txt = scene.add.text(0, 0, label, {
    fontFamily: SANS, fontSize: `${fontSize}px`, color, fontStyle: 'bold',
  }).setOrigin(0.5);
  const bw = Math.ceil(txt.width) + 16;
  const bh = fontSize >= 12 ? 22 : 18;
  const g = scene.add.graphics();
  g.fillStyle(0x12100d, 0.92);
  g.fillPoints(chamferPoints(-bw / 2, -bh / 2, bw, bh, 4), true);
  g.lineStyle(1, borderColor, 0.7);
  g.strokePoints(chamferPoints(-bw / 2, -bh / 2, bw, bh, 4), true, true);
  return { box: scene.add.container(0, 0, [g, txt]), w: bw };
}

function elementOfUpgrade(upg: Upgrade): Element | null {
  const e = upg.effect.unlockSpell?.element;
  if (e) return e;
  const m = upg.id.match(/^(?:spell|shop)_(metal|wood|water|fire|earth)/);
  return m ? (m[1] as Element) : null;
}

/** 切角矩形路径（左上、右下各切一刀） */
function chamferPoints(
  x: number, y: number, w: number, h: number, cut: number,
): Phaser.Geom.Point[] {
  return [
    new Phaser.Geom.Point(x + cut, y),
    new Phaser.Geom.Point(x + w, y),
    new Phaser.Geom.Point(x + w, y + h - cut),
    new Phaser.Geom.Point(x + w - cut, y + h),
    new Phaser.Geom.Point(x, y + h),
    new Phaser.Geom.Point(x, y + cut),
  ];
}

/** 元素色柔光井（径向渐变 + 细环），按元素与半径缓存 */
function elementWellTexture(
  scene: Phaser.Scene, element: Element | null, r: number, tint: number,
): string {
  const ss = RENDER_SCALE >= 2 ? 2 : 1;
  const pad = 10;
  const size = r * 2 + pad * 2;
  return bakeCanvasTexture(
    scene, `shop/well2/${element ?? 't'}/${tint}/${r}/${ss}`,
    Math.round(size * ss), Math.round(size * ss),
    (ctx) => {
      ctx.scale(ss, ss);
      ctx.translate(pad + r, pad + r);
      // 深墨底托（0x101314 alpha 0.55）代替高饱和元素色光圈，图标法器本身的颜色成为唯一主色
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, 'rgba(16,19,20,0.55)');
      g.addColorStop(0.62, 'rgba(16,19,20,0.38)');
      g.addColorStop(1, 'rgba(16,19,20,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, r, 0, Math.PI * 2);
      ctx.fill();
      // 内盘：压暗底让图标从墨托里浮出来
      ctx.fillStyle = 'rgba(8,11,12,0.50)';
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.76, 0, Math.PI * 2);
      ctx.fill();
      // 暖金低透明细环（线宽 1.2，alpha 0.35）
      ctx.strokeStyle = 'rgba(201,168,106,0.35)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(0, 0, r * 0.86, 0, Math.PI * 2);
      ctx.stroke();
      // 顶 / 底 小菱形刻记
      ctx.fillStyle = 'rgba(201,168,106,0.45)';
      for (const sy of [-1, 1]) {
        const cy = sy * r * 0.88;
        ctx.beginPath();
        ctx.moveTo(0, cy - 2);
        ctx.lineTo(2, cy);
        ctx.lineTo(0, cy + 2);
        ctx.lineTo(-2, cy);
        ctx.closePath();
        ctx.fill();
      }
    },
  );
}

/** 绘制元素徽记：元素色切角小方章 + 五行字 */
function createElementBadge(
  scene: Phaser.Scene, element: Element | null, tint: number, size: number,
): Phaser.GameObjects.Container | null {
  if (!element) return null;
  // v1.2.41：统一五行纹章（形状 + 颜色双区分），与升级卡角标 / 图鉴 / 伤害明细 / 掉落提示同源
  const tex = emblemTexture(scene, element);
  if (!tex) return null;
  const badge = scene.add.container(0, 0);
  badge.add(scene.add.image(0, 0, tex).setDisplaySize(size * 1.12, size * 1.12));
  badge.setData('tint', tint);
  return badge;
}

/** 货牌底部 / 右侧购买键（可购买 = 金框金价；买不起 = 置灰 + 差额） */
interface BuyButtonHandle {
  container: Phaser.GameObjects.Container;
  setHover: (on: boolean) => void;
  update: (price: number, coin: number) => void;
}

function createBuyButton(
  scene: Phaser.Scene, w: number, h: number, price: number, coin: number, portrait: boolean,
): BuyButtonHandle {
  const container = scene.add.container(0, 0);
  const g = scene.add.graphics();
  const content = scene.add.container(0, 0);
  container.add(g);
  container.add(content);

  let canAfford = coin >= price;
  let hovered = false;

  const paint = (): void => {
    g.clear();
    const x = -w / 2;
    const y = -h / 2;
    const cut = portrait ? 6 : 7;
    // 投影
    g.fillStyle(0x000000, 0.42);
    g.fillPoints(chamferPoints(x, y + 2, w, h, cut), true);
    if (canAfford) {
      // 暗金板 + 金边
      g.fillStyle(hovered ? 0x4a3a21 : 0x352a1a, 0.96);
      g.fillPoints(chamferPoints(x, y, w, h, cut), true);
      // 顶部高光（沿切角内沿铺，不越出板外）
      g.fillStyle(0xffffff, hovered ? 0.07 : 0.04);
      g.fillPoints([
        new Phaser.Geom.Point(x + cut, y),
        new Phaser.Geom.Point(x + w, y),
        new Phaser.Geom.Point(x + w, y + h * 0.42),
        new Phaser.Geom.Point(x, y + h * 0.42),
        new Phaser.Geom.Point(x, y + cut),
      ], true);
      g.lineStyle(hovered ? 1.6 : 1.3, hovered ? 0xf6dca8 : 0xd3b170, 0.95);
      g.strokePoints(chamferPoints(x, y, w, h, cut), true, true);
      // 左侧竖条强调（可购买才亮）
      g.fillStyle(GOLD_BRIGHT, hovered ? 0.85 : 0.45);
      g.fillRect(x + 2, y + 6, 1.4, h - 12);
    } else {
      // 置灰板：去饱和 + 低对比边线
      g.fillStyle(0x171b1c, 0.94);
      g.fillPoints(chamferPoints(x, y, w, h, cut), true);
      g.lineStyle(1.1, 0x5d625f, 0.62);
      g.strokePoints(chamferPoints(x, y, w, h, cut), true, true);
    }
  };

  const rebuild = (): void => {
    content.removeAll(true);
    const shortfall = price - coin;
    const mainLabel = canAfford ? `${price} ${COIN_NAME}` : '灵钱不足';
    const mainFs = portrait ? 13 : 14;
    const main = scene.add.text(0, canAfford ? 0 : -5, mainLabel, {
      fontFamily: SANS,
      fontSize: `${mainFs}px`,
      color: canAfford ? CINE.brightGold : '#e0947c',
      fontStyle: 'bold',
    }).setOrigin(0.5);
    content.add(main);
    if (canAfford) {
      const icon = scene.add.image(0, 0.5, coinTexture(scene))
        .setDisplaySize(portrait ? 12 : 15, portrait ? 12 : 15)
        .setTint(GOLD_BRIGHT);
      // 图标 + 间距 + 文案整体居中
      const totalW = icon.displayWidth + 4 + main.width;
      icon.setX(-totalW / 2 + icon.displayWidth / 2);
      main.setX(-totalW / 2 + icon.displayWidth + 4 + main.width / 2);
      content.add(icon);
    } else {
      const sub = scene.add.text(0, 0, `差 ${shortfall} ${COIN_NAME}`, {
        fontFamily: SANS,
        fontSize: '11px',
        color: '#f0a080',
        fontStyle: 'bold',
      }).setOrigin(0, 0.5);
      const iconSz = 12;
      const coinIcon = scene.add.image(0, 0.5, coinTexture(scene)).setDisplaySize(iconSz, iconSz);
      // 图标 + 4px + 差额文字整体居中于按钮（批次 G：补齐缺额行小灵钱图标）
      const totalW = iconSz + 4 + sub.width;
      const leftX = -totalW / 2;
      coinIcon.setPosition(leftX + iconSz / 2, 10.5);
      sub.setPosition(leftX + iconSz + 4, 10);
      content.add(coinIcon);
      content.add(sub);
    }
  };

  paint();
  rebuild();

  return {
    container,
    setHover(on: boolean): void {
      if (!canAfford || on === hovered) return;
      hovered = on;
      paint();
    },
    update(nextPrice: number, nextCoin: number): void {
      price = nextPrice;
      coin = nextCoin;
      const next = coin >= price;
      if (next !== canAfford) {
        canAfford = next;
        if (!canAfford) hovered = false;
      }
      paint();
      rebuild();
    },
  };
}

export function createShopGoodsCard(
  scene: Phaser.Scene, cfg: ShopGoodsCardConfig,
): Phaser.GameObjects.Container {
  const { upg, portrait } = cfg;
  const w = Math.round(cfg.w);
  const h = Math.round(cfg.h);
  const taken = cfg.taken ?? 0;
  const index = cfg.index ?? 0;
  const element = elementOfUpgrade(upg);
  const tierColor = cineRarityColor(upg);
  const cardTint = element ? ELEMENT_COLORS[element] : tierColor;
  const elementColor = element ? ELEMENT_COLORS[element] : GOLD_BRIGHT;

  // 桌面货牌也用 'panel' 暗石板档：裂缝只在左右边缘、石面更暗，
  // 不再用贯穿式 'card' 裂缝光丝穿过品阶与描述文字背后
  const backdrop: SteleBackdrop = createSteleBackdrop(
    scene, w, h, cardTint, index,
    { mistPad: portrait ? 14 : 18, style: 'panel' },
  );

  const children: Phaser.GameObjects.GameObject[] = [...backdrop.parts];
  // 顶边 2px 品阶细线（批次 F）：与三选一卡同一品阶语言，不随叠加上限变色
  const shopTopEdge = scene.add.graphics();
  shopTopEdge.fillStyle(tierColor, 0.9);
  shopTopEdge.fillRect(-w / 2 + 14, -h / 2 + 2, w - 28, 2);
  children.push(shopTopEdge);
  const iconRef = upgradeIcon(scene, upg);
  const tierLabel = rarityLabel(upg);
  // 左上直接显示容量比例（如 `0/4 层` / `2/8 层`），替换看不出上限的「未修习」
  const stackLabel = `${stackRatioText(upg, taken)} 层`;

  let nameText: Phaser.GameObjects.Text;
  let buy: BuyButtonHandle;

  if (portrait) {
    // ================= 手机：横向行卡 =================
    const iconSize = h < 100 ? 34 : 40;
    const wellR = Math.round(iconSize * 0.86);
    const wellCx = -w / 2 + Math.max(42, wellR + 18);
    const wellCy = -1;
    const wellSize = (wellR + 10) * 2;
    children.push(
      scene.add.image(wellCx, wellCy, elementWellTexture(scene, element, wellR, cardTint))
        .setDisplaySize(wellSize, wellSize),
    );
    const mobRing = scene.add.graphics();
    drawCapacityRing(mobRing, wellCx, wellCy, wellR + 4, upg.maxStacks, taken, { lineWidth: 2.4 });
    children.push(mobRing);
    const iconImg = scene.add.image(wellCx, wellCy, iconRef.tex)
      .setDisplaySize(iconSize, iconSize);
    if (iconRef.tint !== undefined) iconImg.setTint(iconRef.tint);
    children.push(iconImg);

    // 右端购买键
    const bw = 82;
    const bh = 38;
    buy = createBuyButton(scene, bw, bh, cfg.price, cfg.coin, true);
    buy.container.setPosition(w / 2 - 12 - bw / 2, 0);
    children.push(buy.container);

    const textX = wellCx + wellR + 10;
    const textMaxX = w / 2 - 12 - bw - 10;
    const textW = Math.max(60, textMaxX - textX);

    // 字号锁死 11px（不再往下缩到 9px），放不下按可用行数截断；行块整体居中且上下各留 7px
    const availDescH = Math.max(24, h - 58);
    const descFs = 11;
    const lineGap = 2;
    const maxLines = Math.max(1, Math.floor((availDescH + lineGap) / (descFs + lineGap)));
    const cpl = Math.max(6, Math.floor(textW / (descFs * 1.06)));
    const allLines = wrapByChars(upg.desc, cpl).split('\n');
    let descBody = allLines.slice(0, maxLines).join('\n');
    if (allLines.length > maxLines) {
      descBody = descBody.replace(/[，。、；：,.]$/, '') + '…';
    }
    const descLineCount = descBody.split('\n').length;
    const descH = descLineCount * descFs + Math.max(0, descLineCount - 1) * lineGap;
    const blockH = 30 + descH + 14;
    const topY = -blockH / 2 + 7;

    const hasBadge = element !== null;
    const badgeSize = 18;
    let nameX = textX;
    if (hasBadge) {
      const badge = createElementBadge(scene, element, cardTint, badgeSize)!;
      badge.setPosition(textX + badgeSize / 2, topY);
      children.push(badge);
      nameX += badgeSize + 6;
    }
    nameText = scene.add.text(nameX, topY, upg.name, {
      fontFamily: FONT_SERIF,
      fontSize: h < 100 ? '15px' : '17px',
      color: CINE.ivory,
      fontStyle: 'bold',
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0, 0.5);
    children.push(nameText);

    const metaY = topY + 18;
    const maxMetaW = Math.max(40, textW - 8);
    const metaLabel = tierLabel.length * 11 <= maxMetaW - 12
      ? tierLabel
      : tierLabel.slice(0, Math.max(2, Math.floor((maxMetaW - 20) / 11))) + '…';
    const metaPill = createShopTierPill(scene, metaLabel, tierColor, upg.rarity, 11);
    metaPill.box.setPosition(textX + metaPill.w / 2 - 4, metaY);
    children.push(metaPill.box);
    const inlineMeta = scene.add.text(textX + metaPill.w - 2 + 6, metaY, shopMetaLabel(upg, taken), {
      fontFamily: SANS,
      fontSize: '11px',
      color: '#cfc6b4',
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0, 0.5);
    // 剩余宽度不足时不硬塞类别与层数，保住品阶小牌不被挤压
    if (inlineMeta.x + inlineMeta.width < textMaxX - 4) children.push(inlineMeta);
    else inlineMeta.destroy();

    const descText = scene.add.text(textX, topY + 30, descBody, {
      fontFamily: SANS,
      fontSize: `${descFs}px`,
      color: CINE.muted,
      lineSpacing: lineGap,
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0, 0);
    children.push(descText);
  } else {
    // ================= 桌面：竖向货牌 =================
    // 顶部：元素徽记 + 已修习（左），品阶墨底切角牌（右，与三选一卡视觉同源）
    const topRowY = -h / 2 + 22;
    const badgeSize = 24;
    if (element) {
      const badge = createElementBadge(scene, element, cardTint, badgeSize)!;
      badge.setPosition(-w / 2 + 17 + badgeSize / 2, topRowY);
      children.push(badge);
    }
    const stackText = scene.add.text(-w / 2 + 17 + badgeSize + (element ? 7 : -2), topRowY, stackLabel, {
      fontFamily: SANS,
      fontSize: '11px',
      color: '#cfc6b4',
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0, 0.5);
    children.push(stackText);
    const tierPill = createShopTierPill(scene, tierLabel, tierColor, upg.rarity, 12);
    tierPill.box.setPosition(w / 2 - 14 - tierPill.w / 2, topRowY);
    children.push(tierPill.box);

    // 分隔细线 + 小菱形（与石碑卡同款）
    const ruleY = -h / 2 + 42;
    const rule = scene.add.graphics();
    rule.lineStyle(1, GOLD, 0.16);
    const shopCat = scene.add.text(0, ruleY, cardRuleLabel(upg, { compact: w < 176 }), {
      fontFamily: SANS, fontSize: '11px', color: '#e2d4b4', fontStyle: 'bold', shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0.5);
    const shopCatHalf = Math.ceil(shopCat.width / 2) + 9;
    rule.lineBetween(-w / 2 + 30, ruleY, -shopCatHalf, ruleY);
    rule.lineBetween(shopCatHalf, ruleY, w / 2 - 14, ruleY);
    children.push(shopCat);
    rule.fillStyle(elementColor, 0.85);
    const dx = -w / 2 + 19;
    rule.fillPoints([
      new Phaser.Geom.Point(dx, ruleY - 2.4), new Phaser.Geom.Point(dx + 2.4, ruleY),
      new Phaser.Geom.Point(dx, ruleY + 2.4), new Phaser.Geom.Point(dx - 2.4, ruleY),
    ], true);
    children.push(rule);

    // 图标井
    const wellR = 38;
    const iconSize = 56;
    const wellY = -h * 0.145;
    const wellSize = (wellR + 10) * 2;
    children.push(
      scene.add.image(0, wellY, elementWellTexture(scene, element, wellR, cardTint))
        .setDisplaySize(wellSize, wellSize),
    );
    const wellRing = scene.add.graphics();
      drawCapacityRing(wellRing, 0, wellY, wellR + 4, upg.maxStacks, taken, { lineWidth: 3.2 });
    children.push(wellRing);
    const iconImg = scene.add.image(0, wellY, iconRef.tex).setDisplaySize(iconSize, iconSize);
    if (iconRef.tint !== undefined) iconImg.setTint(iconRef.tint);
    children.push(iconImg);

    // 名称（随图标井上移，给下方增益对比行腾位）
    const nameY = (wellY + wellR + 4) + 21;
    nameText = scene.add.text(0, nameY, upg.name, {
      fontFamily: FONT_SERIF,
      fontSize: '21px',
      color: CINE.ivory,
      fontStyle: 'bold',
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0.5);
    children.push(nameText);

    // 购买键（底部）
    const bw = w - 36;
    const bh = 32;
    const buyY = h / 2 - 30;
    buy = createBuyButton(scene, bw, bh, cfg.price, cfg.coin, false);
    buy.container.setPosition(0, buyY);
    children.push(buy.container);

    // 增益对比行（批次 F）：商店买法术最关心的「选后单次伤害 / 首层预览」暖金高亮一行
    const gainY = nameY + 25;
    const gainText = scene.add.text(0, gainY, buildGainPreview(upg, cfg.stats ?? null, taken, { compact: false }), {
      fontFamily: SANS,
      fontSize: '11px',
      color: CINE.brightGold,
      fontStyle: 'bold',
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0.5);
    gainText.setData('gainPreview', true);
    children.push(gainText);

    // 描述：对比行与购买键之间，字号下限 11px，3 行容量保持不破
    const descTop = gainY + 9;
    const descBottom = buyY - bh / 2 - 6;
    let descFs = 12;
    const lineGap = 2;
    let maxLines = 1;
    let allLines: string[] = [];
    for (let i = 0; i < 5; i++) {
      maxLines = Math.max(1, Math.floor((descBottom - descTop) / (descFs + lineGap)));
      const cpl = Math.max(6, Math.floor((w - 36) / (descFs * 1.08)));
      allLines = wrapByChars(upg.desc, cpl).split('\n');
      if (allLines.length <= maxLines || descFs <= 11) break;
      descFs -= 1;
    }
    let descBody = allLines.slice(0, maxLines).join('\n');
    if (allLines.length > maxLines) {
      descBody = descBody.replace(/[，。、；：,.]$/, '') + '…';
    }
    const descText = scene.add.text(0, descTop, descBody, {
      fontFamily: SANS,
      fontSize: `${descFs}px`,
      color: CINE.muted,
      align: 'center',
      lineSpacing: lineGap,
      shadow: STELE_TEXT_SHADOW,
    }).setOrigin(0.5, 0);
    children.push(descText);
  }

  const card = scene.add.container(cfg.x, cfg.y, children);
  card.setDepth(cfg.depth ?? UI_DEPTH.OVERLAY_2);
  card.setSize(w, h);
  card.setInteractive({ useHandCursor: true });

  // 入场：与三选一卡同款的轻托起
  card.setAlpha(0);
  card.setY(cfg.y + 14);
  const enter = scene.tweens.add({
    targets: card,
    alpha: 1,
    y: cfg.y,
    duration: 320,
    delay: index * 90,
    ease: 'Cubic.easeOut',
  });
  card.setData('enterTween', enter);
  // 复用 confirmCineCard 的金线扫过确认反馈（石碑提亮形状也按 stele 处理）
  card.setData('style', 'cinematic');
  card.setData('stele', true);
  // 刷新扣费后余额可能跌破售价：由坊市刷新时调用，实时把购买键置灰 / 恢复金色
  card.setData('updateShopState', (nextPrice: number, nextCoin: number) => {
    buy.update(nextPrice, nextCoin);
  });

  card.once(Phaser.GameObjects.Events.DESTROY, () => backdrop.dispose());

  card.on('pointerover', () => {
    (card.getData('enterTween') as Phaser.Tweens.Tween | undefined)?.stop();
    card.setAlpha(1);
    nameText.setColor(CINE.brightIvory);
    if (!portrait) {
      scene.tweens.add({ targets: card, scaleX: 1.015, scaleY: 1.015, duration: 120 });
    }
    backdrop.setHover(true);
    buy.setHover(true);
  });
  card.on('pointerout', () => {
    nameText.setColor(CINE.ivory);
    if (!portrait) {
      scene.tweens.add({ targets: card, scaleX: 1, scaleY: 1, duration: 120 });
    }
    backdrop.setHover(false);
    buy.setHover(false);
  });

  return card;
}