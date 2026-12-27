/**
 * 主菜单右侧 3A 电影概念底图：「雷渊天剑冢 · 黑日蚀环」。
 *
 * 纯景物叙事（不画人物、不复用旧黑袍剪影）：
 * - 天幕：黑日食金冠（日冕细丝 + 耀斑环 + 裂月残边）+ 体积风暴云 + 天光光束；
 * - 远景：中点位移劈理山脉（多层大气透视与山脊受光边）+ 远寺尺度点；
 * - 中景：天门残阙巨柱与断裂横梁、玄铁锁链悬索、旋绕悬浮剑阵；
 * - 主体：镇魔巨剑（八面剑身、错金云雷纹、雷纹裂隙、如意云纹剑格、编绳柄、圆首红穗飘带）
 *   倒插入镇雷祭坛石纹与绝壁岩峰，峰下翻涌云海；
 * - 光影：冷青月色轮廓光 × 祭坛暖金反弹光双向照明，统一暗角与胶片颗粒。
 *
 * 全部为纯 Canvas2D 静态烘焙（一次性生成纹理），游戏每帧零额外绘制成本。
 */
import { paintBirds, paintPagoda } from './CinematicKeyArt';

const TAU = Math.PI * 2;

interface Pt { x: number; y: number }

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/** 山脊：主峰群包络（高低错落的山头与深谷）叠加多尺度分形细节，避免平顶台地感 */
function fractalRidge(
  x0: number, x1: number, yBase: number, amp: number,
  depth: number, random: () => number,
): Pt[] {
  const peakCount = 6;
  const peaks: Array<{ x: number; h: number; w: number }> = [];
  for (let p = 0; p < peakCount; p++) {
    peaks.push({
      x: x0 + ((p + 0.2 + random() * 0.6) / peakCount) * (x1 - x0),
      h: amp * (0.45 + random() * 1.15),
      w: (x1 - x0) * (0.045 + random() * 0.075),
    });
  }
  const envelope = (x: number): number => {
    let val = 0;
    for (const pk of peaks) {
      const d = Math.abs(x - pk.x) / pk.w;
      val = Math.max(val, pk.h * Math.exp(-d * d * 1.35));
    }
    return val;
  };

  let pts: Pt[] = [];
  const n0 = 64;
  for (let i = 0; i <= n0; i++) {
    const x = x0 + (i / n0) * (x1 - x0);
    pts.push({ x, y: yBase - envelope(x) - amp * 0.08 });
  }
  for (let d = 0; d < depth - 3; d++) {
    const next: Pt[] = [pts[0]];
    const scale = amp * Math.pow(0.48, d + 1) * 0.42;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      const mx = (a.x + b.x) * 0.5;
      const my = (a.y + b.y) * 0.5 + (random() - 0.5) * scale * 1.4;
      next.push({ x: mx, y: my }, b);
    }
    pts = next;
  }
  return pts;
}

/** 画一层远近山脉：多层受光坡面晕染 + 局部山脊短高光（不画整条等高线） */
function paintCragLayer(
  ctx: CanvasRenderingContext2D, w: number, h: number,
  baseY: number, amp: number, depth: number,
  topColor: string, bottomColor: string,
  rimColor: string, rimAlpha: number,
  moonX: number, random: () => number,
): void {
  const pts = fractalRidge(-w * 0.04, w * 1.04, baseY, amp, depth, random);
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(pts[0].x, h);
  ctx.lineTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.lineTo(pts[pts.length - 1].x, h);
  ctx.closePath();
  const g = ctx.createLinearGradient(0, baseY - amp * 1.4, 0, baseY + amp * 0.6);
  g.addColorStop(0, topColor);
  g.addColorStop(1, bottomColor);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.clip();

  for (let i = 3; i < pts.length - 3; i += 4) {
    const p = pts[i];
    if (p.y < pts[i - 3].y || p.y < pts[i + 3].y) {
      const litOnLeft = p.x < moonX;
      const grad = ctx.createLinearGradient(p.x - 20, p.y, p.x + 20, p.y + 80);
      grad.addColorStop(0, litOnLeft ? 'rgba(140,182,192,0.10)' : 'rgba(0,0,0,0.22)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + (litOnLeft ? 34 : -34), p.y + 110);
      ctx.lineTo(p.x + (litOnLeft ? -8 : 8), p.y + 120);
      ctx.closePath();
      ctx.fill();
    }
  }

  ctx.strokeStyle = rimColor.replace('$A', String(rimAlpha * 0.55));
  ctx.lineWidth = 1.2;
  for (let i = 5; i < pts.length - 6; i++) {
    const p = pts[i];
    const peakLike = p.y < pts[i - 5].y && p.y < pts[i + 5].y;
    if (!peakLike) continue;
    const dir = moonX >= p.x ? 1 : -1;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    for (let k = 1; k <= 4; k++) {
      const q = pts[dir > 0 ? i + k : i - k];
      ctx.lineTo(q.x, q.y);
    }
    ctx.stroke();
  }
  ctx.restore();
}

/** 柔和径向雾团 */
function glowPuff(
  ctx: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number,
  color: string, alpha: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, ry / Math.max(1, rx));
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, rx);
  g.addColorStop(0, color.replace('$A', alpha.toFixed(3)));
  g.addColorStop(0.55, color.replace('$A', (alpha * 0.45).toFixed(3)));
  g.addColorStop(1, color.replace('$A', '0'));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, rx, 0, TAU);
  ctx.fill();
  ctx.restore();
}

/** 黑日蚀环 + 日冕流火 + 耀斑光晕 */
function paintBlackSun(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, R: number, random: () => number,
): void {
  // 外圈大范围冷金散射
  glowPuff(ctx, cx, cy, R * 3.6, R * 3.6, 'rgba(176,170,134,$A)', 0.20);
  glowPuff(ctx, cx, cy, R * 1.9, R * 1.9, 'rgba(238,210,146,$A)', 0.26);

  // 日冕细丝（长短交错的辐射流线）
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 150; i++) {
    const a = (i / 150) * TAU + (random() - 0.5) * 0.03;
    const inner = R * 1.005;
    const len = R * (0.12 + Math.pow(random(), 2.4) * 0.55);
    const outer = inner + len;
    const sx = Math.cos(a), sy = Math.sin(a);
    const g = ctx.createLinearGradient(cx + sx * inner, cy + sy * inner, cx + sx * outer, cy + sy * outer);
    g.addColorStop(0, 'rgba(255,224,152,0.22)');
    g.addColorStop(0.4, 'rgba(238,192,110,0.07)');
    g.addColorStop(1, 'rgba(238,192,110,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.2 + random() * 2.8;
    ctx.beginPath();
    ctx.moveTo(cx + sx * inner, cy + sy * inner);
    const bend = (random() - 0.5) * R * 0.12;
    ctx.quadraticCurveTo(
      cx + sx * (inner + len * 0.5) - sy * bend,
      cy + sy * (inner + len * 0.5) + sx * bend,
      cx + sx * outer, cy + sy * outer,
    );
    ctx.stroke();
  }
  ctx.restore();

  // 亮金冠环（左侧更亮，形成不对称月牙日冕）
  const corona = ctx.createRadialGradient(cx, cy, R * 0.88, cx, cy, R * 1.2);
  corona.addColorStop(0, 'rgba(255,236,180,0)');
  corona.addColorStop(0.32, 'rgba(255,229,162,0.92)');
  corona.addColorStop(0.48, 'rgba(244,195,104,0.55)');
  corona.addColorStop(0.78, 'rgba(214,146,64,0.14)');
  corona.addColorStop(1, 'rgba(214,146,64,0)');
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = corona;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.2, 0, TAU);
  ctx.fill();

  // 左侧炽白月牙边（多层渐隐描边模拟高温辉光，无生硬端点）
  for (const [lw, alpha] of [[0.06, 0.10], [0.036, 0.20], [0.02, 0.42], [0.008, 0.85]] as const) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * 1.045, Math.PI * (0.66 - lw * 1.6), Math.PI * (1.52 + lw * 1.6));
    ctx.strokeStyle = `rgba(255,246,218,${alpha})`;
    ctx.lineWidth = R * lw;
    ctx.stroke();
  }
  ctx.restore();

  // 蚀暗黑核：带微弱暗红斑驳与边缘暗影
  const core = ctx.createRadialGradient(cx - R * 0.2, cy - R * 0.15, R * 0.1, cx, cy, R);
  core.addColorStop(0, '#070b12');
  core.addColorStop(0.78, '#0b111a');
  core.addColorStop(1, '#1a1915');
  ctx.fillStyle = core;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.004, 0, TAU);
  ctx.fill();

  // 黑核表面隐约云气流动
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.clip();
  for (let i = 0; i < 22; i++) {
    const a = random() * TAU, r = random() * R * 0.85;
    glowPuff(ctx, cx + Math.cos(a) * r, cy + Math.sin(a) * r, R * (0.2 + random() * 0.3), R * 0.18, 'rgba(38,50,64,$A)', 0.20);
  }
  ctx.restore();
}

/** 体积风暴云带：先用亮边光团打底，再叠偏暗云体团，做出受背光体积感 */
function paintStormClouds(
  ctx: CanvasRenderingContext2D, cx: number, cy: number, spreadX: number, spreadY: number,
  count: number, baseR: number, litRgba: string, bodyRgba: string, bodyAlpha: number,
  lightX: number, lightY: number, random: () => number,
): void {
  for (let i = 0; i < count; i++) {
    const x = cx + (random() - 0.5) * spreadX;
    const y = cy + (random() - 0.5) * spreadY;
    const r = baseR * (0.55 + random() * 0.95);
    // 朝向光源方向偏移的受光面
    const dx = lightX - x, dy = lightY - y;
    const dl = Math.hypot(dx, dy) || 1;
    glowPuff(ctx, x + (dx / dl) * r * 0.18, y + (dy / dl) * r * 0.18, r * 1.08, r * 0.46, litRgba, 0.20);
    glowPuff(ctx, x, y, r, r * 0.40, bodyRgba, bodyAlpha);
  }
}

/**
 * 八面古剑（局部坐标：剑格中心为 (0,0)，剑身朝 +y，剑柄朝 -y，总长 len）。
 * 金行古剑与镇魔天剑共用同一套器型语言，detail 控制浮雕层数。
 */
function drawHeroAncientSword(
  ctx: CanvasRenderingContext2D,
  bladeLen: number, bladeHalfW: number, hiltLen: number,
  detail: 'hero' | 'minor',
  random: () => number,
): void {
  const tipY = bladeLen;
  const guardTopY = -bladeHalfW * 0.45;
  const hiltBottomY = guardTopY - hiltLen;

  // 外部剑气辉光（镇魔天剑带微金青剑意）
  if (detail === 'hero') {
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    glowPuff(ctx, 0, bladeLen * 0.45, bladeHalfW * 6.5, bladeLen * 0.55, 'rgba(120,196,206,$A)', 0.16);
    ctx.restore();
  }

  // ---------- 1. 剑身八面锻造钢体 ----------
  // 外轮廓
  const bladePath = () => {
    ctx.beginPath();
    ctx.moveTo(0, tipY);
    ctx.lineTo(-bladeHalfW, bladeHalfW * 0.42);
    ctx.lineTo(-bladeHalfW * 0.92, guardTopY + bladeHalfW * 0.6);
    ctx.lineTo(bladeHalfW * 0.92, guardTopY + bladeHalfW * 0.6);
    ctx.lineTo(bladeHalfW, bladeHalfW * 0.42);
    ctx.closePath();
  };
  bladePath();
  // 先上整体冷钢底
  const steelBase = ctx.createLinearGradient(-bladeHalfW, 0, bladeHalfW, 0);
  steelBase.addColorStop(0, '#26353f');
  steelBase.addColorStop(0.26, '#6d8590');
  steelBase.addColorStop(0.5, '#b8ccd1');
  steelBase.addColorStop(0.72, '#4c6470');
  steelBase.addColorStop(1, '#1d2932');
  ctx.fillStyle = steelBase;
  ctx.fill();

  // 分面：左外刃面、左内刃面、右内刃面、右外刃面，做出八面中脊立体反光
  const faces: Array<[number, number, string, string]> = [
    [-bladeHalfW, -bladeHalfW * 0.68, '#1e2c35', '#3f5460'],
    [-bladeHalfW * 0.68, 0, '#6e8996', '#b2c9d0'],
    [0, bladeHalfW * 0.68, '#89a4af', '#3f5865'],
    [bladeHalfW * 0.68, bladeHalfW, '#354954', '#19252d'],
  ];
  for (const [xL, xR, cTop, cBot] of faces) {
    const grad = ctx.createLinearGradient(0, guardTopY, 0, tipY);
    grad.addColorStop(0, cTop);
    grad.addColorStop(0.7, cBot);
    grad.addColorStop(1, cTop);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(xR, tipY - (Math.abs(xR) / bladeHalfW) * bladeHalfW * 0.3);
    ctx.lineTo(xL, tipY - (Math.abs(xL) / bladeHalfW) * bladeHalfW * 0.3);
    const tL = (xL + bladeHalfW) / (bladeHalfW * 2);
    const tR = (xR + bladeHalfW) / (bladeHalfW * 2);
    ctx.lineTo(-bladeHalfW * 0.92 + bladeHalfW * 1.84 * tL, guardTopY + bladeHalfW * 0.6);
    ctx.lineTo(-bladeHalfW * 0.92 + bladeHalfW * 1.84 * tR, guardTopY + bladeHalfW * 0.6);
    ctx.closePath();
    ctx.fill();
  }

  // 中脊两侧细窄高光折射带
  for (const [dx, col] of [[-0.11, 'rgba(214,236,242,0.30)'], [0.11, 'rgba(18,28,36,0.32)']] as const) {
    ctx.strokeStyle = col;
    ctx.lineWidth = bladeHalfW * 0.12;
    ctx.beginPath();
    ctx.moveTo(dx * bladeHalfW, guardTopY + bladeHalfW * 0.6);
    ctx.lineTo(dx * bladeHalfW * 0.4, tipY - bladeHalfW * 0.4);
    ctx.stroke();
  }
  // 中脊亮棱线
  ctx.strokeStyle = 'rgba(236,248,250,0.36)';
  ctx.lineWidth = detail === 'hero' ? 1.6 : 1;
  ctx.beginPath();
  ctx.moveTo(0, guardTopY + bladeHalfW * 0.6);
  ctx.lineTo(0, tipY - bladeHalfW * 0.2);
  ctx.stroke();

  // 暗色开刃线
  ctx.strokeStyle = 'rgba(16,24,30,0.65)';
  ctx.lineWidth = detail === 'hero' ? 1.2 : 0.8;
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * bladeHalfW * 0.68, guardTopY + bladeHalfW * 0.6);
    ctx.lineTo(s * bladeHalfW * 0.68, tipY - bladeHalfW * 0.75);
    ctx.stroke();
  }

  if (detail === 'hero') {
    // 错金云雷纹带（靠近剑格的一段几何回纹）
    ctx.save();
    ctx.strokeStyle = 'rgba(222,186,98,0.88)';
    ctx.lineWidth = 1.35;
    const bandTop = guardTopY + bladeHalfW * 0.9;
    const bandBottom = guardTopY + bladeHalfW * 3.5;
    for (const s of [-1, 1]) {
      const bx = s * bladeHalfW * 0.42;
      ctx.beginPath();
      ctx.moveTo(bx, bandTop);
      ctx.lineTo(bx, bandBottom);
      ctx.stroke();
      for (let k = 0; k < 4; k++) {
        const yy = bandTop + k * (bandBottom - bandTop) / 4 + 2;
        const u = bladeHalfW * 0.22;
        ctx.beginPath();
        ctx.moveTo(bx - u * 0.5, yy + u);
        ctx.lineTo(bx - u * 0.5, yy);
        ctx.lineTo(bx + u * 0.5, yy);
        ctx.lineTo(bx + u * 0.5, yy + u * 0.7);
        ctx.lineTo(bx, yy + u * 0.7);
        ctx.stroke();
      }
    }

    // 剑身古篆铭文（沿中脊竖排几何符文，似古金错文）
    ctx.strokeStyle = 'rgba(226,190,104,0.68)';
    ctx.lineWidth = 1.2;
    const runeCount = 7;
    for (let k = 0; k < runeCount; k++) {
      const ry = bandBottom + bladeHalfW * 1.2 + k * bladeHalfW * 2.25;
      if (ry > tipY * 0.72) break;
      ctx.beginPath();
      ctx.moveTo(-bladeHalfW * 0.2, ry);
      ctx.lineTo(bladeHalfW * 0.2, ry);
      ctx.moveTo(0, ry - bladeHalfW * 0.45);
      ctx.lineTo(0, ry + bladeHalfW * 0.55);
      if (k % 2 === 0) {
        ctx.moveTo(-bladeHalfW * 0.16, ry + bladeHalfW * 0.3);
        ctx.lineTo(bladeHalfW * 0.16, ry + bladeHalfW * 0.3);
      } else {
        ctx.moveTo(-bladeHalfW * 0.18, ry + bladeHalfW * 0.5);
        ctx.lineTo(bladeHalfW * 0.2, ry - bladeHalfW * 0.1);
      }
      ctx.stroke();
    }

    // 剑身天雷裂隙：青金电弧沿剑脊附近分叉游走（用发光描边）
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (let b = 0; b < 3; b++) {
      const startY = tipY * (0.52 + b * 0.14);
      const side = b % 2 === 0 ? 1 : -1;
      let px = side * bladeHalfW * 0.12;
      let py = startY;
      const pts: Pt[] = [{ x: px, y: py }];
      for (let s = 0; s < 7; s++) {
        px += side * (random() * bladeHalfW * 0.45 - bladeHalfW * 0.14);
        py = Math.min(tipY - bladeHalfW * 0.8, py + bladeLen * 0.018 + random() * bladeLen * 0.018);
        px = clamp(px, -bladeHalfW * 0.66, bladeHalfW * 0.66);
        pts.push({ x: px, y: py });
      }
      for (const [wLine, col] of [[5, 'rgba(110,214,232,0.22)'], [1.6, 'rgba(186,246,255,0.92)']] as const) {
        ctx.strokeStyle = col;
        ctx.lineWidth = wLine;
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
        ctx.stroke();
      }
    }
    ctx.restore();
    ctx.restore();
  }

  // 剑身边缘描金/钢亮边
  bladePath();
  ctx.strokeStyle = 'rgba(198,222,230,0.34)';
  ctx.lineWidth = detail === 'hero' ? 1.2 : 0.9;
  ctx.stroke();

  // ---------- 2. 如意卷云宽剑格（玄铁 + 鎏金浮雕 + 青玉心） ----------
  const gw = bladeHalfW * (detail === 'hero' ? 2.85 : 2.5);
  const gh = bladeHalfW * (detail === 'hero' ? 1.25 : 1.1);
  const guardY = guardTopY - gh * 0.35;
  const guardPath = () => {
    ctx.beginPath();
    ctx.moveTo(-bladeHalfW * 0.7, guardY + gh * 0.45);
    // 左翼：向内勾云、向外张开回勾云头
    ctx.bezierCurveTo(-gw * 0.35, guardY + gh * 0.5, -gw * 0.62, guardY + gh * 0.36, -gw, guardY + gh * 0.08);
    ctx.bezierCurveTo(-gw * 1.12, guardY - gh * 0.08, -gw * 1.08, guardY - gh * 0.62, -gw * 0.88, guardY - gh * 0.72);
    ctx.bezierCurveTo(-gw * 0.72, guardY - gh * 0.78, -gw * 0.64, guardY - gh * 0.52, -gw * 0.56, guardY - gh * 0.58);
    ctx.bezierCurveTo(-gw * 0.38, guardY - gh * 0.70, -bladeHalfW * 0.9, guardY - gh * 0.62, -bladeHalfW * 0.72, guardY - gh * 0.58);
    ctx.lineTo(bladeHalfW * 0.72, guardY - gh * 0.58);
    ctx.bezierCurveTo(bladeHalfW * 0.9, guardY - gh * 0.62, gw * 0.38, guardY - gh * 0.70, gw * 0.56, guardY - gh * 0.58);
    ctx.bezierCurveTo(gw * 0.64, guardY - gh * 0.52, gw * 0.72, guardY - gh * 0.78, gw * 0.88, guardY - gh * 0.72);
    ctx.bezierCurveTo(gw * 1.08, guardY - gh * 0.62, gw * 1.12, guardY - gh * 0.08, gw, guardY + gh * 0.08);
    ctx.bezierCurveTo(gw * 0.62, guardY + gh * 0.36, gw * 0.35, guardY + gh * 0.5, bladeHalfW * 0.7, guardY + gh * 0.45);
    ctx.closePath();
  };

  // 剑格投影与鎏金外缘
  guardPath();
  const guardGold = ctx.createLinearGradient(0, guardY - gh, 0, guardY + gh * 0.6);
  guardGold.addColorStop(0, '#d6b46c');
  guardGold.addColorStop(0.45, '#8c6b34');
  guardGold.addColorStop(1, '#3f3118');
  ctx.fillStyle = guardGold;
  ctx.fill();

  // 内部玄铁胎体（留一圈金边）
  ctx.save();
  ctx.translate(0, guardY);
  ctx.scale(0.90, 0.74);
  ctx.translate(0, -guardY);
  guardPath();
  const ironG = ctx.createLinearGradient(-gw, guardY - gh, gw, guardY + gh);
  ironG.addColorStop(0, '#4a5a63');
  ironG.addColorStop(0.4, '#28343c');
  ironG.addColorStop(1, '#151d23');
  ctx.fillStyle = ironG;
  ctx.fill();
  ctx.restore();

  if (detail === 'hero') {
    // 剑格卷云浮雕高光弧
    ctx.strokeStyle = 'rgba(236,205,132,0.85)';
    ctx.lineWidth = 1.6;
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(s * bladeHalfW * 0.85, guardY - gh * 0.12);
      ctx.bezierCurveTo(s * gw * 0.36, guardY - gh * 0.45, s * gw * 0.58, guardY - gh * 0.2, s * gw * 0.86, guardY - gh * 0.46);
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(s * gw * 0.82, guardY - gh * 0.36, gh * 0.20, 0.3, TAU - 0.5);
      ctx.stroke();
    }
  }

  // 中央嵌宝铜座 + 发光灵玉珠
  const bossR = bladeHalfW * (detail === 'hero' ? 0.66 : 0.56);
  ctx.fillStyle = '#d2ae62';
  ctx.beginPath();
  ctx.arc(0, guardY - gh * 0.06, bossR * 1.25, 0, TAU);
  ctx.fill();
  const gem = ctx.createRadialGradient(-bossR * 0.3, guardY - gh * 0.06 - bossR * 0.3, bossR * 0.08, 0, guardY - gh * 0.06, bossR);
  gem.addColorStop(0, '#e9fffb');
  gem.addColorStop(0.38, '#7ad6d2');
  gem.addColorStop(1, '#1a5b63');
  ctx.fillStyle = gem;
  ctx.beginPath();
  ctx.arc(0, guardY - gh * 0.06, bossR, 0, TAU);
  ctx.fill();
  if (detail === 'hero') {
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    glowPuff(ctx, 0, guardY - gh * 0.06, bossR * 3.6, bossR * 3.6, 'rgba(110,232,226,$A)', 0.42);
    ctx.restore();
  }

  // ---------- 3. 编绳剑柄 + 铜箍 ----------
  const gripTopY = hiltBottomY + hiltLen * 0.12;
  const gripBotY = guardY - gh * 0.55;
  const hw = bladeHalfW * 0.46;
  ctx.fillStyle = '#2a1d14';
  ctx.fillRect(-hw, gripTopY, hw * 2, gripBotY - gripTopY);

  // 菱形交叉缠绳：每根绳带独立明暗渐变与边缘线
  const ropeCols = Math.max(3, Math.round(hiltLen / (bladeHalfW * 0.72)));
  const stepY = (gripBotY - gripTopY) / ropeCols;
  for (let i = -1; i <= ropeCols; i++) {
    const y0 = gripTopY + i * stepY;
    for (const dir of [-1, 1]) {
      const lg = ctx.createLinearGradient(0, y0, 0, y0 + stepY * 1.4);
      lg.addColorStop(0, '#6a4b32');
      lg.addColorStop(0.45, '#3d2a1d');
      lg.addColorStop(1, '#21160f');
      ctx.fillStyle = lg;
      ctx.beginPath();
      if (dir === 1) {
        ctx.moveTo(-hw, y0);
        ctx.lineTo(-hw + hw * 0.36, y0);
        ctx.lineTo(hw, y0 + stepY * 1.5);
        ctx.lineTo(hw - hw * 0.36, y0 + stepY * 1.5);
      } else {
        ctx.moveTo(hw, y0);
        ctx.lineTo(hw - hw * 0.36, y0);
        ctx.lineTo(-hw, y0 + stepY * 1.5);
        ctx.lineTo(-hw + hw * 0.36, y0 + stepY * 1.5);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
  // 剑柄两侧暗棱收边
  ctx.fillStyle = 'rgba(0,0,0,0.42)';
  ctx.fillRect(-hw, gripTopY, hw * 0.24, gripBotY - gripTopY);
  ctx.fillRect(hw * 0.76, gripTopY, hw * 0.24, gripBotY - gripTopY);

  // 上下鎏金箍
  for (const cy of [gripTopY - hiltLen * 0.04, gripBotY - hiltLen * 0.06]) {
    const ch = hiltLen * 0.09;
    const cg = ctx.createLinearGradient(-hw * 1.22, 0, hw * 1.22, 0);
    cg.addColorStop(0, '#6c5028');
    cg.addColorStop(0.35, '#ecd08e');
    cg.addColorStop(0.65, '#b48c45');
    cg.addColorStop(1, '#4f391c');
    ctx.fillStyle = cg;
    ctx.beginPath();
    ctx.roundRect(-hw * 1.22, cy, hw * 2.44, ch, ch * 0.25);
    ctx.fill();
  }

  // ---------- 4. 圆环剑首（外金内铜圆首） ----------
  const pomR = bladeHalfW * 0.86;
  const pomCY = hiltBottomY - pomR * 0.55;
  const pomG = ctx.createLinearGradient(-pomR, pomCY - pomR, pomR, pomCY + pomR);
  pomG.addColorStop(0, '#f0d592');
  pomG.addColorStop(0.5, '#a8803e');
  pomG.addColorStop(1, '#4a3618');
  ctx.fillStyle = pomG;
  ctx.beginPath();
  ctx.arc(0, pomCY, pomR, 0, TAU);
  ctx.fill();
  ctx.fillStyle = '#1d282f';
  ctx.beginPath();
  ctx.arc(0, pomCY, pomR * 0.44, 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(52,36,16,0.85)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(0, pomCY, pomR * 0.78, 0, TAU);
  ctx.stroke();

  // ---------- 5. 剑首红穗结绳与两条长风飘带（镇魔剑专属，微剑不画以免太碎） ----------
  if (detail === 'hero') {
    drawSwordStreamers(ctx, 0, pomCY, pomR, bladeHalfW, bladeLen);
  }
}

/** 剑首垂下的深绯古绶：从圆首环孔穿出打结，两条随风翻卷的丝带带折面暗纹 */
function drawSwordStreamers(
  ctx: CanvasRenderingContext2D, x: number, pomCY: number, pomR: number,
  bladeHalfW: number, bladeLen: number,
): void {
  const knotX = x, knotY = pomCY + pomR * 0.55;
  // 穿环细绳结
  ctx.strokeStyle = '#6d1915';
  ctx.lineWidth = Math.max(2, bladeHalfW * 0.2);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(knotX - pomR * 0.22, pomCY);
  ctx.quadraticCurveTo(knotX, knotY + bladeHalfW * 0.5, knotX + pomR * 0.22, pomCY);
  ctx.stroke();
  ctx.fillStyle = '#7c1d17';
  ctx.beginPath();
  ctx.arc(knotX, knotY + bladeHalfW * 0.35, bladeHalfW * 0.34, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(240,190,110,0.5)';
  ctx.fillRect(knotX - bladeHalfW * 0.32, knotY + bladeHalfW * 0.32, bladeHalfW * 0.64, 2);

  const startX = knotX, startY = knotY + bladeHalfW * 0.45;
  const ribbons = [
    { w: bladeHalfW * 1.05, L: bladeLen * 0.44, lift: -bladeHalfW * 4.2, dip: bladeHalfW * 2.2, a: 0.96 },
    { w: bladeHalfW * 0.76, L: bladeLen * 0.34, lift: -bladeHalfW * 1.6, dip: bladeHalfW * 4.6, a: 0.92 },
  ];
  for (const rb of ribbons) {
    ctx.save();
    ctx.globalAlpha = rb.a;
    const topPts: Pt[] = [];
    const botPts: Pt[] = [];
    const N = 16;
    for (let i = 0; i <= N; i++) {
      const t = i / N;
      const bx = startX + rb.L * t;
      const wave = Math.sin(t * Math.PI * 2.1) * bladeHalfW * 1.15 * t;
      const cy = startY + rb.lift * t + rb.dip * Math.sin(t * Math.PI) + wave;
      const hw2 = rb.w * (0.5 - t * 0.12);
      topPts.push({ x: bx, y: cy - hw2 });
      botPts.push({ x: bx, y: cy + hw2 });
    }
    ctx.beginPath();
    ctx.moveTo(topPts[0].x, topPts[0].y);
    for (let i = 1; i < N - 1; i++) ctx.lineTo(topPts[i].x, topPts[i].y);
    ctx.lineTo(topPts[N].x - rb.L * 0.07, topPts[N].y + rb.w * 0.35);
    ctx.lineTo(topPts[N].x + rb.L * 0.02, topPts[N].y + rb.w * 0.2);
    ctx.lineTo(botPts[N].x - rb.L * 0.04, botPts[N].y - rb.w * 0.15);
    ctx.lineTo(botPts[N].x - rb.L * 0.06, botPts[N].y);
    for (let i = N - 1; i >= 0; i--) ctx.lineTo(botPts[i].x, botPts[i].y);
    ctx.closePath();
    const rg = ctx.createLinearGradient(startX, startY - rb.w * 3, startX + rb.L, startY + rb.w * 3);
    rg.addColorStop(0, '#7a1713');
    rg.addColorStop(0.3, '#b02d21');
    rg.addColorStop(0.55, '#64120f');
    rg.addColorStop(0.78, '#9e2a1e');
    rg.addColorStop(1, '#3f0c0a');
    ctx.fillStyle = rg;
    ctx.fill();

    // 丝带中脊折痕与下缘金线滚边
    ctx.strokeStyle = 'rgba(48,8,6,0.55)';
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    for (let i = 1; i <= N; i++) {
      ctx.lineTo((topPts[i].x + botPts[i].x) * 0.5, (topPts[i].y + botPts[i].y) * 0.5);
    }
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232,180,100,0.32)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(botPts[0].x, botPts[0].y - 0.6);
    for (let i = 1; i <= N; i++) ctx.lineTo(botPts[i].x, botPts[i].y - 0.6);
    ctx.stroke();
    ctx.restore();
  }
}

/** 画一把悬浮小飞剑：外发光 + 八面古剑缩微 */
function paintFloatingSword(
  ctx: CanvasRenderingContext2D, x: number, y: number,
  len: number, angle: number, alpha: number, tintGlow: string,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(angle);
  // 浮剑环绕剑气（收束贴剑身的薄辉，不做大光柱）
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  glowPuff(ctx, 0, len * 0.12, len * 0.11, len * 0.38, tintGlow, alpha * 0.26);
  ctx.restore();
  ctx.globalAlpha = alpha;
  // drawHeroAncientSword 的剑格在 (0,0)、剑尖在 +y：整体居中偏移后绘制
  ctx.translate(0, -len * 0.36);
  const bl = len * 0.68;
  drawHeroAncientSword(ctx, bl, len * 0.056, len * 0.20, 'minor', () => 0.5);
  ctx.restore();
}

/** 玄铁锁链：沿悬链线逐节绘制交替朝向的铁环（正面椭圆环 + 侧面窄环） */
function paintChain(
  ctx: CanvasRenderingContext2D,
  x0: number, y0: number, x1: number, y1: number,
  sag: number, linkLen: number, alpha: number,
): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  // 悬链线采样点与弧长步进
  const approx = Math.hypot(x1 - x0, y1 - y0) + sag * 0.8;
  const count = Math.max(4, Math.round(approx / (linkLen * 0.78)));
  const posAt = (t: number): Pt => ({
    x: x0 + (x1 - x0) * t,
    y: y0 + (y1 - y0) * t + Math.sin(Math.PI * t) * sag,
  });
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    const p = posAt(t);
    const pNext = posAt(Math.min(1, t + 0.01));
    const pPrev = posAt(Math.max(0, t - 0.01));
    const ang = Math.atan2(pNext.y - pPrev.y, pNext.x - pPrev.x);
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(ang);
    const flat = i % 2 === 0;
    ctx.beginPath();
    ctx.ellipse(0, 0, linkLen * 0.55, flat ? linkLen * 0.34 : linkLen * 0.13, 0, 0, TAU);
    ctx.strokeStyle = '#0b1015';
    ctx.lineWidth = linkLen * (flat ? 0.20 : 0.26);
    ctx.stroke();
    ctx.strokeStyle = flat ? '#6f838d' : '#3f505b';
    ctx.lineWidth = linkLen * (flat ? 0.10 : 0.11);
    ctx.stroke();
    if (flat) {
      // 顶部高光弧
      ctx.beginPath();
      ctx.ellipse(0, 0, linkLen * 0.55, linkLen * 0.34, 0, Math.PI * 1.08, Math.PI * 1.85);
      ctx.strokeStyle = 'rgba(206,230,236,0.75)';
      ctx.lineWidth = linkLen * 0.06;
      ctx.stroke();
    }
    ctx.restore();
  }
  ctx.restore();
}

/** 中式天门残阙石柱：3D 双立面 + 抱框石额 + 飞檐翘角柱顶斗拱 */
function paintRuinPillar(
  ctx: CanvasRenderingContext2D, x: number, baseY: number, height: number, width: number,
  brokenTop: boolean, litFromLeft: boolean,
): void {
  const topY = baseY - height;
  const sideW = width * 0.34;
  const frontX0 = x - width * 0.5 + (litFromLeft ? 0 : sideW);
  const frontW = width - sideW;

  ctx.save();
  const fg = ctx.createLinearGradient(frontX0, 0, frontX0 + frontW, 0);
  fg.addColorStop(0, litFromLeft ? '#425157' : '#1e282d');
  fg.addColorStop(0.5, litFromLeft ? '#303d43' : '#2c383e');
  fg.addColorStop(1, litFromLeft ? '#222c31' : '#172025');
  ctx.fillStyle = fg;
  ctx.beginPath();
  ctx.moveTo(frontX0, baseY);
  ctx.lineTo(frontX0, topY);
  ctx.lineTo(frontX0 + frontW, topY);
  ctx.lineTo(frontX0 + frontW, baseY);
  ctx.closePath();
  ctx.fill();

  const sx0 = litFromLeft ? frontX0 + frontW : x - width * 0.5;
  ctx.fillStyle = '#10181d';
  ctx.beginPath();
  ctx.moveTo(sx0, baseY);
  ctx.lineTo(sx0, topY - height * 0.008);
  ctx.lineTo(sx0 + (litFromLeft ? 1 : -1) * sideW, topY - height * 0.02);
  ctx.lineTo(sx0 + (litFromLeft ? 1 : -1) * sideW, baseY - height * 0.01);
  ctx.closePath();
  ctx.fill();

  ctx.strokeStyle = litFromLeft ? 'rgba(186,212,218,0.42)' : 'rgba(150,178,186,0.20)';
  ctx.lineWidth = 1.3;
  ctx.beginPath();
  const edgeX = litFromLeft ? frontX0 : sx0 + (litFromLeft ? 1 : -1) * sideW;
  ctx.moveTo(edgeX, baseY);
  ctx.lineTo(edgeX, topY);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(8,14,18,0.42)';
  ctx.lineWidth = 1;
  for (let k = 1; k < 11; k++) {
    const yy = topY + (height / 11) * k;
    ctx.beginPath();
    ctx.moveTo(frontX0 + 2, yy);
    ctx.lineTo(frontX0 + frontW - 2, yy + 1.2);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(6,11,15,0.5)';
  ctx.lineWidth = 1.6;
  for (const fx of [frontX0 + frontW * 0.22, frontX0 + frontW * 0.78]) {
    ctx.beginPath();
    ctx.moveTo(fx, topY + height * 0.04);
    ctx.lineTo(fx, baseY - height * 0.03);
    ctx.stroke();
  }

  for (const bandT of [0.07, 0.86]) {
    const by = topY + height * bandT;
    const bh = height * 0.03;
    ctx.fillStyle = 'rgba(124,96,48,0.50)';
    ctx.fillRect(frontX0, by, frontW, bh);
    ctx.strokeStyle = 'rgba(222,188,114,0.48)';
    ctx.lineWidth = 1;
    ctx.strokeRect(frontX0, by, frontW, bh);
    for (let xx = frontX0 + 4; xx < frontX0 + frontW - 5; xx += 7) {
      ctx.strokeRect(xx, by + bh * 0.25, 3.2, bh * 0.5);
    }
  }

  const capW = width * 2.15, capH = height * 0.055;
  if (!brokenTop) {
    ctx.fillStyle = '#263238';
    ctx.fillRect(x - width * 0.72, topY - capH * 0.9, width * 1.44, capH * 0.9);
    ctx.fillRect(x - width * 0.92, topY - capH * 1.7, width * 1.84, capH * 0.8);
    ctx.beginPath();
    ctx.moveTo(x - capW * 0.5, topY - capH * 2.45);
    ctx.quadraticCurveTo(x - capW * 0.22, topY - capH * 1.9, x, topY - capH * 2.35);
    ctx.quadraticCurveTo(x + capW * 0.22, topY - capH * 1.9, x + capW * 0.5, topY - capH * 2.45);
    ctx.lineTo(x + capW * 0.44, topY - capH * 1.55);
    ctx.lineTo(x - capW * 0.44, topY - capH * 1.55);
    ctx.closePath();
    const eg = ctx.createLinearGradient(x - capW * 0.5, topY - capH * 2.4, x, topY - capH * 1.4);
    eg.addColorStop(0, '#53676e');
    eg.addColorStop(0.5, '#34434a');
    eg.addColorStop(1, '#1b252a');
    ctx.fillStyle = eg;
    ctx.fill();
    ctx.strokeStyle = 'rgba(214,232,236,0.5)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(frontX0, topY + 3);
    ctx.lineTo(frontX0 + frontW * 0.24, topY - height * 0.022);
    ctx.lineTo(frontX0 + frontW * 0.52, topY + height * 0.01);
    ctx.lineTo(frontX0 + frontW * 0.78, topY - height * 0.028);
    ctx.lineTo(frontX0 + frontW, topY - height * 0.006);
    ctx.lineTo(frontX0 + frontW, topY + height * 0.02);
    ctx.lineTo(frontX0, topY + height * 0.02);
    ctx.closePath();
    ctx.fillStyle = '#485a62';
    ctx.fill();
  }

  const pedW = width * 1.48, pedH = height * 0.05;
  ctx.fillStyle = '#141d22';
  ctx.fillRect(x - pedW * 0.5, baseY - pedH, pedW, pedH * 2.4);
  ctx.fillStyle = '#2b383e';
  ctx.fillRect(x - pedW * 0.56, baseY - pedH * 0.3, pedW * 1.12, pedH * 0.42);
  ctx.restore();
}

/** 断石牌坊横梁：飞檐翘角轮廓 + 下沿斗拱齿 + 参差断口 */
function paintBrokenLintel(
  ctx: CanvasRenderingContext2D, x0: number, x1: number, y: number, thickness: number,
): void {
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0, y + thickness * 0.05);
  ctx.bezierCurveTo(x0 + (x1 - x0) * 0.4, y - thickness * 0.22, x1 - thickness * 1.4, y - thickness * 0.28, x1, y - thickness * 0.85);
  ctx.lineTo(x1 - thickness * 0.22, y + thickness * 0.22);
  ctx.lineTo(x1 + thickness * 0.10, y + thickness * 0.52);
  ctx.lineTo(x1 - thickness * 0.28, y + thickness * 0.86);
  ctx.lineTo(x1 - thickness * 0.05, y + thickness * 1.05);
  ctx.lineTo(x0, y + thickness * 1.18);
  ctx.closePath();
  const lg = ctx.createLinearGradient(0, y - thickness * 0.8, 0, y + thickness * 1.2);
  lg.addColorStop(0, '#4d6067');
  lg.addColorStop(0.35, '#2b383e');
  lg.addColorStop(1, '#131b20');
  ctx.fillStyle = lg;
  ctx.fill();
  ctx.strokeStyle = 'rgba(196,220,226,0.40)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(x0, y + thickness * 0.05);
  ctx.bezierCurveTo(x0 + (x1 - x0) * 0.4, y - thickness * 0.22, x1 - thickness * 1.4, y - thickness * 0.28, x1, y - thickness * 0.85);
  ctx.stroke();

  ctx.fillStyle = '#1c262c';
  for (let xx = x0 + thickness * 0.35; xx < x1 - thickness * 1.2; xx += thickness * 0.52) {
    ctx.fillRect(xx, y + thickness * 1.08, thickness * 0.24, thickness * 0.26);
    ctx.fillRect(xx - thickness * 0.05, y + thickness * 1.3, thickness * 0.34, thickness * 0.16);
  }
  ctx.restore();
}

/** 绝壁岩峰（多切面黑花岗岩 + 受光棱线 + 裂缝） */
function paintSummitRock(
  ctx: CanvasRenderingContext2D, cx: number, peakY: number, w: number, h: number,
  random: () => number,
): void {
  const baseY = peakY + h;
  ctx.save();
  // 主峰外轮廓（锯齿山脊）
  const ridge: Pt[] = [
    { x: cx - w * 0.62, y: baseY },
    { x: cx - w * 0.46, y: peakY + h * 0.30 },
    { x: cx - w * 0.33, y: peakY + h * 0.18 },
    { x: cx - w * 0.22, y: peakY + h * 0.07 },
    { x: cx - w * 0.07, y: peakY },
    { x: cx + w * 0.05, y: peakY + h * 0.025 },
    { x: cx + w * 0.18, y: peakY + h * 0.10 },
    { x: cx + w * 0.34, y: peakY + h * 0.22 },
    { x: cx + w * 0.52, y: peakY + h * 0.45 },
    { x: cx + w * 0.70, y: baseY },
  ];
  ctx.beginPath();
  ctx.moveTo(ridge[0].x, baseY + h * 0.4);
  for (const p of ridge) ctx.lineTo(p.x, p.y);
  ctx.lineTo(ridge[ridge.length - 1].x, baseY + h * 0.4);
  ctx.closePath();
  const rockG = ctx.createLinearGradient(cx - w * 0.4, peakY, cx + w * 0.4, baseY);
  rockG.addColorStop(0, '#28363c');
  rockG.addColorStop(0.35, '#172126');
  rockG.addColorStop(1, '#080d10');
  ctx.fillStyle = rockG;
  ctx.fill();

  ctx.clip();
  // 切面几何块面：左受光冷灰、右背光深墨
  const facets: Array<[Pt, Pt, Pt, string]> = [
    [ridge[3], ridge[4], { x: cx - w * 0.14, y: baseY }, '#3b4c54'],
    [ridge[4], ridge[5], { x: cx + w * 0.02, y: baseY }, '#2b3b43'],
    [ridge[2], ridge[3], { x: cx - w * 0.30, y: baseY }, '#27353c'],
    [ridge[5], ridge[7], { x: cx + w * 0.20, y: baseY }, '#10181d'],
  ];
  for (const [a, b, c, col] of facets) {
    ctx.fillStyle = col;
    ctx.globalAlpha = 0.55;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // 岩体裂理线
  for (let i = 0; i < 36; i++) {
    const rx = cx - w * 0.45 + random() * w * 0.9;
    const ry = peakY + random() * h * 0.8;
    ctx.strokeStyle = random() > 0.5 ? 'rgba(130,158,168,0.16)' : 'rgba(3,7,10,0.55)';
    ctx.lineWidth = 1 + random() * 1.5;
    ctx.beginPath();
    ctx.moveTo(rx, ry);
    ctx.lineTo(rx + (random() - 0.5) * w * 0.12, ry + h * (0.08 + random() * 0.18));
    ctx.stroke();
  }
  ctx.restore();

  // 山脊受光面局部碎高光（断续、柔和，只出现在朝向黑日的几段短脊上）
  for (const [i0, i1, al] of [[3, 5, 0.32], [5, 6, 0.18], [2, 3, 0.14]] as const) {
    const a = ridge[i0], b = ridge[i1];
    const g = ctx.createLinearGradient(a.x, a.y, b.x, b.y);
    g.addColorStop(0, `rgba(190,218,226,${al})`);
    g.addColorStop(1, 'rgba(190,218,226,0)');
    ctx.strokeStyle = g;
    ctx.lineWidth = 1.3;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
  }
  // 岩脚冷雾漫射，柔化岩台与云海交界
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  glowPuff(ctx, cx - w * 0.1, peakY + h * 0.55, w * 0.55, h * 0.35, 'rgba(130,176,188,$A)', 0.12);
  ctx.restore();
}

/** 镇雷祭坛刻印：倒插巨剑四周的发光八边雷纹阵与裂缝金光 */
function paintThunderSeal(
  ctx: CanvasRenderingContext2D, x: number, y: number, R: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(1, 0.26); // 贴地透视椭圆
  ctx.globalCompositeOperation = 'lighter';

  // 地面暖金蓄光
  const g = ctx.createRadialGradient(0, 0, 0, 0, 0, R * 1.6);
  g.addColorStop(0, 'rgba(255,218,120,0.55)');
  g.addColorStop(0.45, 'rgba(224,150,58,0.22)');
  g.addColorStop(1, 'rgba(224,150,58,0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(0, 0, R * 1.6, 0, TAU);
  ctx.fill();

  // 双圈金环与八角连线
  for (const rr of [R * 0.62, R * 0.92, R * 1.18]) {
    ctx.strokeStyle = 'rgba(255,214,118,0.62)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(0, 0, rr, 0, TAU);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,220,130,0.52)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let i = 0; i <= 8; i++) {
    const a = (i % 8) * TAU / 8 - Math.PI / 2;
    const px = Math.cos(a) * R * 0.92, py = Math.sin(a) * R * 0.92;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // 八方位雷纹短符
  for (let i = 0; i < 8; i++) {
    const a = (i + 0.5) * TAU / 8 - Math.PI / 2;
    ctx.save();
    ctx.rotate(a + Math.PI / 2);
    ctx.translate(0, -R * 1.05);
    ctx.strokeStyle = 'rgba(255,232,160,0.78)';
    ctx.lineWidth = 3;
    ctx.strokeRect(-8, -9, 16, 18);
    ctx.beginPath();
    ctx.moveTo(-5, 0);
    ctx.lineTo(5, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();
}

/** 浮石碎块（2–3 个受光/背光切面多边形） */
function paintFloatingShard(
  ctx: CanvasRenderingContext2D, x: number, y: number, size: number,
  rot: number, alpha: number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.globalAlpha = alpha;
  ctx.beginPath();
  ctx.moveTo(-size * 0.55, -size * 0.1);
  ctx.lineTo(-size * 0.15, -size * 0.55);
  ctx.lineTo(size * 0.5, -size * 0.28);
  ctx.lineTo(size * 0.42, size * 0.38);
  ctx.lineTo(-size * 0.2, size * 0.52);
  ctx.closePath();
  ctx.fillStyle = '#1b272d';
  ctx.fill();
  // 受光顶面
  ctx.beginPath();
  ctx.moveTo(-size * 0.55, -size * 0.1);
  ctx.lineTo(-size * 0.15, -size * 0.55);
  ctx.lineTo(size * 0.5, -size * 0.28);
  ctx.lineTo(size * 0.12, size * 0.05);
  ctx.closePath();
  ctx.fillStyle = '#465b64';
  ctx.fill();
  ctx.strokeStyle = 'rgba(188,214,222,0.42)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/**
 * 主入口：绘制整幅「雷渊天剑冢 · 黑日蚀环」主菜单概念底图。
 */
export function paintSwordTombKeyArt(
  ctx: CanvasRenderingContext2D, w: number, h: number, random: () => number,
): void {
  const portrait = h > w * 1.12;
  const m = Math.min(w, h);

  // 构图锚点（桌面右侧黄金视觉区；竖屏放在四张按钮下方的整片留白区，完全不压标题与按钮）
  // 竖屏主视觉舞台：标题金线在 ~0.296H、按钮上沿在 ~0.507H，二者之间 y∈[0.31H, 0.495H] 整块让给黑日+巨剑，
  // 不再把剑尖压到 0.988H（那里会被第 4 颗按钮和底部版本号挡住）
  const swordTipX = w * (portrait ? 0.50 : 0.745);
  const swordTipY = h * (portrait ? 0.472 : 0.815);
  const tilt = portrait ? 0.10 : -0.15; // 桌面剑首微向左倾入蚀日中心；竖屏微向右倾

  const bladeLen = h * (portrait ? 0.092 : 0.46);
  const bladeHalfW = portrait ? w * 0.026 : h * 0.027;
  const hiltLen = bladeHalfW * 4.15;
  // 由世界剑尖精确反推剑格锚点：worldTipX = guardX - bladeLen*sin(tilt)
  const guardX = swordTipX + bladeLen * Math.sin(tilt);
  const guardY = swordTipY - bladeLen * Math.cos(tilt);
  const pomCYLocal = -bladeHalfW * 0.45 - hiltLen - bladeHalfW * 0.86 * 0.55;
  const pomWorldX = guardX - pomCYLocal * Math.sin(tilt);
  const pomWorldY = guardY + pomCYLocal * Math.cos(tilt);

  const sunX = portrait ? pomWorldX + m * 0.006 : pomWorldX + m * 0.01;
  const sunY = portrait ? h * 0.402 : pomWorldY - m * 0.006;
  const sunR = portrait ? w * 0.135 : m * 0.168;

  // ================= 1. 夜空天幕 =================
  const sky = ctx.createLinearGradient(0, 0, 0, h);
  sky.addColorStop(0, '#03070d');
  sky.addColorStop(0.28, '#0b1720');
  sky.addColorStop(0.56, '#172a33');
  sky.addColorStop(0.78, '#2b3533');
  sky.addColorStop(1, '#0b1112');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // 星点（极淡，藏于云层缝隙）
  ctx.fillStyle = 'rgba(210,226,232,0.35)';
  for (let i = 0; i < 90; i++) {
    const sx = random() * w, sy = random() * h * 0.45;
    ctx.fillRect(sx, sy, 1, 1);
  }

  // 蚀日冷青光域（先铺一层大冷光，蚀日金冠稍后叠在上层）
  glowPuff(ctx, sunX, sunY, m * 1.1, m * 0.95, 'rgba(102,156,170,$A)', 0.20);

  // ================= 2. 远景厚重雷暴云与蚀日 =================
  // 高层云幕在蚀日之后
  paintStormClouds(ctx, w * 0.6, sunY * 0.75, w * 1.2, h * 0.28, 55, m * 0.14,
    'rgba(126,166,178,$A)', 'rgba(10,20,27,$A)', 0.78, sunX, sunY, random);

  // 天光光束：画在黑日之后方，从云隙扇形斜射而出（screen 叠加，黑盘遮挡源头）
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  for (let i = 0; i < 9; i++) {
    const a = -Math.PI * 0.5 + (i - 4) * 0.21 + 0.45; // 偏右扇形展开
    const r0 = sunR * 0.9, r1 = m * (1.3 + (i % 3) * 0.2);
    const x0 = sunX + Math.cos(a) * r0, y0 = sunY + Math.sin(a) * r0;
    const x1 = sunX + Math.cos(a) * r1, y1 = sunY + Math.sin(a) * r1;
    const halfSpread = 0.018 + (i % 2) * 0.014;
    const perpX = -Math.sin(a), perpY = Math.cos(a);
    const rayG = ctx.createLinearGradient(x0, y0, x1, y1);
    rayG.addColorStop(0, 'rgba(238,220,168,0.042)');
    rayG.addColorStop(0.35, 'rgba(168,198,204,0.018)');
    rayG.addColorStop(0.75, 'rgba(168,198,204,0.004)');
    rayG.addColorStop(1, 'rgba(168,198,204,0)');
    ctx.fillStyle = rayG;
    ctx.beginPath();
    ctx.moveTo(x0 - perpX * m * 0.004, y0 - perpY * m * 0.004);
    ctx.lineTo(x0 + perpX * m * 0.004, y0 + perpY * m * 0.004);
    ctx.lineTo(x1 + perpX * r1 * halfSpread * 2.2, y1 + perpY * r1 * halfSpread * 2.2);
    ctx.lineTo(x1 - perpX * r1 * halfSpread * 2.2, y1 - perpY * r1 * halfSpread * 2.2);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();

  paintBlackSun(ctx, sunX, sunY, sunR, random);

  // 横穿蚀日的细云带（制造尺度与遮挡层次）
  paintStormClouds(ctx, sunX - w * 0.06, sunY + sunR * 0.32, w * 0.62, sunR * 0.45, 24, sunR * 0.36,
    'rgba(218,206,168,$A)', 'rgba(12,20,26,$A)', 0.76, sunX, sunY, random);
  paintStormClouds(ctx, sunX + w * 0.05, sunY - sunR * 0.55, w * 0.7, sunR * 0.32, 18, sunR * 0.28,
    'rgba(150,178,186,$A)', 'rgba(8,15,21,$A)', 0.72, sunX, sunY, random);

  // 高空飞鸟群作为黑日尺度参照
  paintBirds(ctx, sunX - sunR * 1.2, sunY + sunR * 0.85, sunR * 1.4, random);

  // ================= 3. 劈理山脉（大气透视由远及近；竖屏压低到下半屏衬托剑冢） =================
  paintCragLayer(ctx, w, h, h * (portrait ? 0.458 : 0.46), h * (portrait ? 0.022 : 0.13), 6,
    '#294048', '#16252c', 'rgba(190,222,228,$A)', 0.42, sunX, random);
  paintCragLayer(ctx, w, h, h * (portrait ? 0.470 : 0.55), h * (portrait ? 0.026 : 0.15), 6,
    '#21343c', '#101d23', 'rgba(172,210,220,$A)', 0.45, sunX, random);

  // 远山峰间山寺尺度点
  paintPagoda(ctx, w * (portrait ? 0.19 : 0.585), h * (portrait ? 0.438 : 0.535), m * (portrait ? 0.024 : 0.032));

  // 山间冷雾过渡
  glowPuff(ctx, w * 0.66, h * (portrait ? 0.474 : 0.57), w * 0.45, h * (portrait ? 0.035 : 0.08), 'rgba(142,182,192,$A)', 0.18);
  paintCragLayer(ctx, w, h, h * (portrait ? 0.483 : 0.65), h * (portrait ? 0.028 : 0.17), 6,
    '#18272d', '#0b1418', 'rgba(150,196,208,$A)', 0.38, sunX, random);
  paintCragLayer(ctx, w, h, h * (portrait ? 0.493 : 0.76), h * (portrait ? 0.030 : 0.18), 6,
    '#101c21', '#070d10', 'rgba(130,176,190,$A)', 0.32, sunX, random);

  // ================= 4. 天门残阙（左侧巨柱 + 断梁，右侧残柱构成画框） =================
  const gateBaseY = h * (portrait ? 0.492 : 0.86);
  const leftPillarX = w * (portrait ? 0.11 : 0.545);
  const rightPillarX = w * (portrait ? 0.89 : 0.955);
  const pillarH = h * (portrait ? 0.115 : 0.47);
  const pillarW = Math.max(10, m * (portrait ? 0.042 : 0.058));
  // 左侧背光柱（月光在其右侧，受光面朝右）
  paintRuinPillar(ctx, leftPillarX, gateBaseY, pillarH, pillarW, false, false);
  paintBrokenLintel(
    ctx,
    leftPillarX - pillarW * 0.85,
    leftPillarX + w * (portrait ? 0.12 : 0.135),
    gateBaseY - pillarH * 0.94,
    pillarW * 0.95,
  );
  paintRuinPillar(ctx, rightPillarX, gateBaseY + h * 0.015, pillarH * 0.70, pillarW * 0.92, false, true);

  // 断梁下垂挂一条残链
  paintChain(
    ctx,
    leftPillarX + w * (portrait ? 0.06 : 0.08), gateBaseY - pillarH * 0.88,
    leftPillarX + w * (portrait ? 0.075 : 0.095), gateBaseY - pillarH * 0.58,
      0, m * (portrait ? 0.007 : 0.012), 0.72,
  );

  // ================= 5. 峰下翻涌云海 =================
  for (let i = 0; i < 40; i++) {
    const cx = w * (0.35 + random() * 0.75);
    const cy = h * (portrait ? (0.465 + random() * 0.028) : (0.76 + random() * 0.14));
    const r = w * (0.06 + random() * 0.10);
    glowPuff(ctx, cx, cy - r * 0.12, r, r * 0.32, 'rgba(164,196,202,$A)', 0.13);
    glowPuff(ctx, cx, cy + r * 0.06, r * 1.05, r * 0.30, 'rgba(20,34,40,$A)', 0.32);
  }

  // ================= 6. 中央镇魔绝壁岩峰与剑冢祭坛 =================
  const cragPeakY = swordTipY - h * (portrait ? 0.003 : 0.012);
  paintSummitRock(
    ctx, swordTipX, cragPeakY,
    w * (portrait ? 0.72 : 0.50), h * (portrait ? 0.032 : 0.22), random,
  );
  // 祭坛刻印贴在剑尖入岩处
  paintThunderSeal(ctx, swordTipX, swordTipY + bladeHalfW * 0.5, bladeHalfW * (portrait ? 4.8 : 5.6));

  // 两侧残柱与剑格之间的玄铁锁链（先画链，巨剑压在最前）
  paintChain(
    ctx,
    leftPillarX + pillarW * 0.45, gateBaseY - pillarH * 0.66,
    guardX - bladeHalfW * 2.7, guardY - bladeHalfW * 0.4,
    h * (portrait ? 0.012 : 0.055), m * (portrait ? 0.006 : 0.011), 0.88,
  );
  paintChain(
    ctx,
    guardX + bladeHalfW * 2.7, guardY - bladeHalfW * 0.4,
    rightPillarX - pillarW * 0.4, gateBaseY - pillarH * 0.56,
    h * (portrait ? 0.011 : 0.05), m * (portrait ? 0.006 : 0.011), 0.85,
  );

  // ================= 7. 悬浮剑阵（环绕镇魔天剑的 8 把古剑，前后景深错落） =================
  // 远层 4 把（画在主剑之后、半透明偏冷）
  const formationCx = swordTipX + (guardX - swordTipX) * 0.52;
  const formationCy = swordTipY - bladeLen * 0.50;
  const rx = portrait ? m * 0.25 : w * 0.155;
  const ry = bladeLen * (portrait ? 0.50 : 0.52);
  // 先画椭圆上半圈远剑
  for (let i = 0; i < 4; i++) {
    const a = Math.PI * (1.06 + i * 0.29);
    const sx = formationCx + Math.cos(a) * rx * 1.10;
    const sy = formationCy + Math.sin(a) * ry * 1.08;
    const len = m * (portrait ? 0.092 : 0.135) * (0.84 + (i % 3) * 0.16);
    // 剑尖斜指主剑形成剑阵围困之势
    const inwardAng = Math.atan2(formationCy - sy, formationCx - sx) - Math.PI * 0.5 + Math.PI * 0.5;
    void inwardAng;
    const ang = a + Math.PI * 0.5 + (i % 2 === 0 ? 0.32 : -0.25);
    paintFloatingSword(ctx, sx, sy, len, ang, 0.66, 'rgba(110,196,210,$A)');
  }

  // ================= 8. 镇魔天剑（主视觉核心） =================
  ctx.save();
  ctx.translate(guardX, guardY);
  ctx.rotate(tilt);
  drawHeroAncientSword(ctx, bladeLen, bladeHalfW, hiltLen, 'hero', random);
  ctx.restore();

  // 近层悬浮古剑（画在主剑前，形成前后穿插纵深）
  for (let i = 0; i < 4; i++) {
    const idx = i * 1; // 下半弧 4 把
    const a = Math.PI * (0.08 + idx * 0.28);
    const sx = formationCx + Math.cos(a) * rx;
    const sy = formationCy + Math.sin(a) * ry * 0.86;
    const len = m * (portrait ? 0.10 : 0.148) * (0.86 + (idx % 2) * 0.22);
    // 沿椭圆切线方向旋斩，形成剑阵环绕动势
    const swordAng = a + Math.PI * 0.5 + (idx % 2 === 0 ? -0.28 : 0.24);
    paintFloatingSword(ctx, sx, sy, len, swordAng, 0.95, 'rgba(122,220,226,$A)');
  }

  // ================= 9. 浮石与灵尘 =================
  const shardCount = portrait ? 12 : 22;
  for (let i = 0; i < shardCount; i++) {
    const ang = random() * TAU;
    const dist = (0.2 + random() * 0.85) * (portrait ? w * 0.42 : w * 0.28);
    const sx = guardX + Math.cos(ang) * dist;
    const sy = (guardY + swordTipY) * 0.5 + Math.sin(ang) * bladeLen * 0.62;
    if (sx < w * (portrait ? 0.04 : 0.46)) continue; // 避开左侧菜单阅读区
    const sz = m * (0.008 + Math.pow(random(), 2) * 0.032);
    paintFloatingShard(ctx, sx, sy, sz, (random() - 0.5) * 1.4, 0.65 + random() * 0.35);
  }

  // 山崖脚下的暖金余烬光（祭坛火盆意象，只在崖脚点两小簇暖光）
  for (const side of [-1, 1]) {
    const bx = swordTipX + side * bladeHalfW * (portrait ? 5.5 : 6.5);
    const by = swordTipY + h * (portrait ? 0.012 : 0.016);
    glowPuff(ctx, bx, by, m * 0.045, m * 0.028, 'rgba(255,168,64,$A)', 0.42);
    glowPuff(ctx, bx, by - m * 0.006, m * 0.014, m * 0.012, 'rgba(255,236,176,$A)', 0.75);
  }

  // ================= 10. 统一光影收束：阅读区压暗、暗角与颗粒 =================
  // 桌面压暗左侧按钮与右下小字；竖屏压暗上方标题区、按钮中段与底部，让焦点集中在剑冢窗带
  if (portrait) {
    const topShade = ctx.createLinearGradient(0, 0, 0, h);
    topShade.addColorStop(0, 'rgba(2,6,9,0.66)');
    topShade.addColorStop(0.28, 'rgba(2,6,9,0.46)');
    topShade.addColorStop(0.56, 'rgba(2,6,9,0.34)');
    topShade.addColorStop(0.74, 'rgba(2,6,9,0.12)');
    topShade.addColorStop(0.80, 'rgba(2,6,9,0.0)');
    topShade.addColorStop(1, 'rgba(2,6,9,0.10)');
    ctx.fillStyle = topShade;
    ctx.fillRect(0, 0, w, h);

    // 底部版本号小字保护
    const botShade = ctx.createLinearGradient(0, h * 0.95, 0, h);
    botShade.addColorStop(0, 'rgba(2,5,8,0)');
    botShade.addColorStop(1, 'rgba(2,5,8,0.72)');
    ctx.fillStyle = botShade;
    ctx.fillRect(0, h * 0.95, w, h * 0.05);
  } else {
    const readability = ctx.createLinearGradient(0, 0, w, 0);
    readability.addColorStop(0, 'rgba(2,5,8,0.90)');
    readability.addColorStop(0.34, 'rgba(2,5,8,0.62)');
    readability.addColorStop(0.46, 'rgba(2,5,8,0.16)');
    readability.addColorStop(0.58, 'rgba(2,5,8,0.0)');
    readability.addColorStop(1, 'rgba(2,5,8,0.05)');
    ctx.fillStyle = readability;
    ctx.fillRect(0, 0, w, h);

    // 右下角「第一章 / 东南山脉」小字保护带
    const cornerShade = ctx.createRadialGradient(w * 0.93, h * 0.90, m * 0.03, w * 0.93, h * 0.90, m * 0.26);
    cornerShade.addColorStop(0, 'rgba(2,5,8,0.76)');
    cornerShade.addColorStop(1, 'rgba(2,5,8,0)');
    ctx.fillStyle = cornerShade;
    ctx.fillRect(w * 0.65, h * 0.66, w * 0.35, h * 0.34);
  }

  const vignette = ctx.createRadialGradient(
    portrait ? w * 0.56 : w * 0.70, portrait ? h * 0.82 : h * 0.42, m * 0.18,
    portrait ? w * 0.56 : w * 0.68, portrait ? h * 0.80 : h * 0.46, Math.max(w, h) * (portrait ? 0.92 : 0.78),
  );
  vignette.addColorStop(0, 'rgba(0,0,0,0)');
  vignette.addColorStop(0.65, 'rgba(0,0,0,0.14)');
  vignette.addColorStop(1, 'rgba(0,0,0,0.76)');
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(225,220,198,0.048)';
  const grains = Math.min(6800, Math.floor(w * h / 340));
  for (let i = 0; i < grains; i++) {
    const s = random() > 0.94 ? 1.35 : 0.65;
    ctx.fillRect(random() * w, random() * h, s, s);
  }
}
