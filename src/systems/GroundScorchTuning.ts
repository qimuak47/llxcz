/**
 * 地面残痕纯参数、包络与 Canvas 绘制函数（批次 G / P2-1）。
 * Phaser-free，A 道可在 Node 直接断言参数与包络、浏览器 Canvas 下直接预览绘制。
 */

export type GroundScorchKind = 'vortex' | 'thunder';

export const GROUND_SCORCH_TUNING = {
  poolSize: 40,
  depth: 0.5,
  ySquash: 0.9,
  specs: {
    vortex: { life: 8, peakAlpha: 0.12, fadeIn: 0.22 },
    thunder: { life: 5, peakAlpha: 0.14, fadeIn: 0.14 },
  },
} as const;

export interface GroundScorchSample {
  alpha: number;
  visible: boolean;
}

/** 残痕透明度包络：快起慢落（后段持续线性淡出），age ≥ life 精确消失 */
export function sampleScorchEnvelope(age: number, kind: GroundScorchKind): GroundScorchSample {
  if (age < 0 || age >= GROUND_SCORCH_TUNING.specs[kind].life) {
    return { alpha: 0, visible: false };
  }
  const spec = GROUND_SCORCH_TUNING.specs[kind];
  const life = spec.life;
  const fadeInK = Math.min(1, (age + 0.0001) / spec.fadeIn);
  // 前 35% 保持近峰值，后 65% 平滑线性淡出
  const holdEnd = life * 0.35;
  const fadeOutK = age <= holdEnd ? 1 : Math.max(0, 1 - (age - holdEnd) / (life - holdEnd));
  return { alpha: spec.peakAlpha * fadeInK * fadeOutK, visible: true };
}

/**
 * 纯绘制：火场焦墨圈（128×128 设计坐标）。外圈羽化淡染 + 不规则断续干笔焦环 + 内圈几点淡墨斑。
 * 刻意画成「内圈偏空」的圈，避免一堆火场叠在角色脚下形成实心暗饼。
 */
export function drawVortexScorch(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  const R = w * 0.5;

  // 1) 极淡的外圈暖褐熏痕径向渐变
  const g = ctx.createRadialGradient(cx, cy, R * 0.22, cx, cy, R * 0.94);
  g.addColorStop(0, 'rgba(64, 42, 22, 0.0)');
  g.addColorStop(0.55, 'rgba(64, 42, 22, 0.18)');
  g.addColorStop(0.78, 'rgba(52, 34, 18, 0.42)');
  g.addColorStop(1, 'rgba(64, 42, 22, 0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // 2) 断续干笔焦墨圈（用固定伪随机序列保证每次烘焙一致）
  let seed = 17;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };
  const ringR = R * 0.70;
  const segs = 26;
  ctx.lineCap = 'round';
  for (let i = 0; i < segs; i++) {
    const a0 = (i / segs) * Math.PI * 2 + rand() * 0.08;
    const a1 = a0 + (0.55 + rand() * 0.6) * (Math.PI * 2 / segs);
    const rr = ringR + (rand() - 0.5) * 5.5;
    ctx.beginPath();
    ctx.arc(cx, cy, rr, a0, a1);
    ctx.strokeStyle = `rgba(38, 25, 14, ${(0.42 + rand() * 0.38).toFixed(3)})`;
    ctx.lineWidth = 1.8 + rand() * 2.4;
    ctx.stroke();
  }

  // 3) 内圈零星浅墨斑（烧过的纸灰点）
  for (let i = 0; i < 14; i++) {
    const ang = rand() * Math.PI * 2;
    const rr = R * (0.22 + rand() * 0.46);
    ctx.beginPath();
    ctx.arc(cx + Math.cos(ang) * rr, cy + Math.sin(ang) * rr, 0.8 + rand() * 2.1, 0, Math.PI * 2);
    ctx.fillStyle = `rgba(44, 30, 18, ${(0.18 + rand() * 0.24).toFixed(3)})`;
    ctx.fill();
  }
}

/** 纯绘制：雷击细焦裂纹（96×96 设计坐标）。中心一点焦斑 + 7 条放射状折线裂纹 + 细支叉。 */
export function drawThunderScorch(ctx: CanvasRenderingContext2D, w: number, h: number): void {
  ctx.clearRect(0, 0, w, h);
  const cx = w / 2, cy = h / 2;
  let seed = 91;
  const rand = (): number => {
    seed = (seed * 1103515245 + 12345) & 0x7fffffff;
    return seed / 0x7fffffff;
  };

  // 中心焦斑（柔和径向）
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, w * 0.18);
  g.addColorStop(0, 'rgba(26, 20, 14, 0.85)');
  g.addColorStop(0.5, 'rgba(40, 30, 20, 0.35)');
  g.addColorStop(1, 'rgba(40, 30, 20, 0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  const branches = 7;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let b = 0; b < branches; b++) {
    const baseAng = (b / branches) * Math.PI * 2 + (rand() - 0.5) * 0.35;
    let px = cx, py = cy;
    const steps = 4;
    const maxR = w * (0.32 + rand() * 0.12);
    ctx.beginPath();
    ctx.moveTo(px, py);
    for (let s = 1; s <= steps; s++) {
      const r = (maxR * s) / steps;
      const ang = baseAng + (rand() - 0.5) * 0.5;
      px = cx + Math.cos(ang) * r;
      py = cy + Math.sin(ang) * r;
      ctx.lineTo(px, py);
      // 细支叉
      if (s === 2) {
        const forkAng = ang + (rand() > 0.5 ? 0.55 : -0.55);
        ctx.moveTo(px, py);
        ctx.lineTo(px + Math.cos(forkAng) * 9, py + Math.sin(forkAng) * 9);
        ctx.moveTo(px, py);
      }
    }
    ctx.strokeStyle = 'rgba(24, 20, 15, 0.88)';
    ctx.lineWidth = 1.6;
    ctx.stroke();
  }
}

