/**
 * 电影式主菜单的「关键美术」：孤峰殿宇 + 前景岩壁 + 崖边修士。
 *
 * 这三样是整幅背景里唯一带「叙事」的东西（人在哪、面对什么、远处有什么），
 * 所以从 CinematicMenuScene 里拆出来单独维护：背景烘焙只调这里，不再各自画一遍。
 *
 * 统一的画法约定：
 *   · 剪影一律深色，但**不用纯黑平涂** —— 每个块面都带一条从月光侧到背光侧的
 *     线性渐变，背光处才落到接近纯黑，这样暗部里仍有体积；
 *   · 受光边缘走 `rim()`：先一条宽而淡的冷光，再压一条细而亮的暖白，
 *     月亮在左上，所有受光边都朝左上；
 *   · 细节只在「缩到 1/3 还认得出」的层级上加（披风、飘带、剑、松、飞檐、窗灯），
 *     再细的褶皱在 876 高的屏上只会变成噪点。
 */

/** 画一条受光边：宽而淡的冷光 + 细而亮的暖白。`build` 负责把路径搭好 */
function rim(ctx: CanvasRenderingContext2D, build: () => void, strength = 1): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = `rgba(176,204,208,${0.13 * strength})`;
  ctx.lineWidth = 6;
  build();
  ctx.stroke();
  ctx.strokeStyle = `rgba(232,220,176,${0.5 * strength})`;
  ctx.lineWidth = 1.05;
  build();
  ctx.stroke();
  ctx.restore();
}

const TAU = Math.PI * 2;

/**
 * 孤峰上的殿宇：五层飞檐 + 塔刹 + 一点窗灯。
 *
 * 飞檐两端上翘是它「读得出是塔」的关键；窗灯只给三两点暖色，
 * 冷色画面里那几点暖光既是尺度参照，也是视线落点。
 */
export function paintPagoda(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);

  // 塔基岩峰：把塔「种」在山脊上，而不是浮在空中
  ctx.fillStyle = 'rgba(8,15,17,0.97)';
  ctx.beginPath();
  ctx.moveTo(-size * 1.15, size * 1.0);
  ctx.lineTo(-size * 0.62, size * 0.16);
  ctx.lineTo(-size * 0.28, size * 0.03);
  ctx.lineTo(size * 0.26, size * 0.05);
  ctx.lineTo(size * 0.60, size * 0.22);
  ctx.lineTo(size * 1.20, size * 1.0);
  ctx.closePath();
  ctx.fill();

  const TIERS = 5;
  const tierH = size * 0.34;
  let ridgeY = 0;
  for (let i = 0; i < TIERS; i++) {
    const k = 1 - i * 0.155;             // 逐层收窄
    const w = size * 1.30 * k;           // 檐宽
    const bw = w * 0.50;                 // 塔身宽
    const base = -i * tierH;             // 本层塔身底
    const bodyTop = base - tierH * 0.62;
    const eave = bodyTop + size * 0.03;  // 檐口
    const tip = eave - size * 0.11;      // 檐角（翘起）
    const ridge = bodyTop - size * 0.10; // 屋脊

    ctx.fillStyle = 'rgba(4,9,10,0.96)';
    ctx.fillRect(-bw / 2, bodyTop, bw, base - bodyTop);

    ctx.beginPath();
    ctx.moveTo(-w / 2, tip);
    ctx.quadraticCurveTo(-w * 0.32, eave, -bw * 0.42, ridge);
    ctx.lineTo(bw * 0.42, ridge);
    ctx.quadraticCurveTo(w * 0.32, eave, w / 2, tip);
    ctx.quadraticCurveTo(w * 0.30, eave + size * 0.05, bw * 0.5, eave + size * 0.04);
    ctx.lineTo(-bw * 0.5, eave + size * 0.04);
    ctx.quadraticCurveTo(-w * 0.30, eave + size * 0.05, -w / 2, tip);
    ctx.closePath();
    ctx.fill();

    // 檐口受月光
    rim(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(-w / 2, tip);
      ctx.quadraticCurveTo(-w * 0.32, eave, -bw * 0.42, ridge);
    }, 0.55);

    // 窗灯：只在中间几层点，避免变成一串灯泡
    if (i >= 1 && i <= 3) {
      ctx.fillStyle = 'rgba(236,190,116,0.62)';
      const ww = size * 0.055;
      const wh = size * 0.085;
      ctx.fillRect(-bw * 0.12 - ww / 2, bodyTop + size * 0.09, ww, wh);
      if (i === 2) ctx.fillRect(bw * 0.14 - ww / 2, bodyTop + size * 0.09, ww, wh);
    }
    ridgeY = ridge;
  }

  // 塔刹
  ctx.fillStyle = 'rgba(4,9,10,0.96)';
  ctx.fillRect(-size * 0.028, ridgeY - size * 0.44, size * 0.056, size * 0.44);
  ctx.beginPath();
  ctx.arc(0, ridgeY - size * 0.46, size * 0.05, 0, TAU);
  ctx.fill();
  rim(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-size * 0.028, ridgeY - size * 0.02);
    ctx.lineTo(-size * 0.028, ridgeY - size * 0.44);
  }, 0.5);

  ctx.restore();
}

/** 远处几只飞鸟：纯尺度参照，两三笔带过 */
export function paintBirds(
  ctx: CanvasRenderingContext2D,
  x: number, y: number, spread: number, random: () => number,
): void {
  ctx.save();
  ctx.strokeStyle = 'rgba(214,222,214,0.34)';
  ctx.lineWidth = 1.1;
  ctx.lineCap = 'round';
  for (let i = 0; i < 5; i++) {
    const bx = x + (random() - 0.5) * spread;
    const by = y + (random() - 0.5) * spread * 0.42;
    const s = spread * (0.016 + random() * 0.012);
    const tilt = (random() - 0.5) * 0.5;
    ctx.beginPath();
    ctx.moveTo(bx - s, by + s * 0.35 + tilt * s);
    ctx.quadraticCurveTo(bx - s * 0.4, by - s * 0.55, bx, by);
    ctx.quadraticCurveTo(bx + s * 0.4, by - s * 0.55, bx + s, by + s * 0.35 - tilt * s);
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * 崖边石笋：三两根长短不一的尖岩，左侧受月光。
 *
 * 试过在这里放一棵古松，1:1 下针叶层会读成「蘑菇」/「断枝」，反而抢人物的戏；
 * 尖岩的剪影没有歧义，也和山脊的折线语言一致。
 */
function paintRocks(ctx: CanvasRenderingContext2D, x: number, y: number, size: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#04080a';
  const spikes: Array<[number, number, number, number]> = [
    // [水平偏移, 高, 半宽, 倾角]
    [0, 1.00, 0.30, -0.10],
    [-0.52, 0.60, 0.24, -0.16],
    [0.44, 0.48, 0.22, 0.06],
  ];
  for (const [dx, hk, wk, lean] of spikes) {
    const bx = dx * size;
    const hgt = hk * size;
    const hw = wk * size;
    const tipX = bx + lean * hgt;
    // 不用等腰三角：左右各加一个折肩，剪影才像岩而不是鱼鳍
    ctx.beginPath();
    ctx.moveTo(bx - hw, 0);
    ctx.lineTo(bx - hw * 0.52, -hgt * 0.52);
    ctx.lineTo(tipX, -hgt);
    ctx.lineTo(bx + hw * 0.38, -hgt * 0.44);
    ctx.lineTo(bx + hw, 0);
    ctx.closePath();
    ctx.fill();
    rim(ctx, () => {
      ctx.beginPath();
      ctx.moveTo(bx - hw, 0);
      ctx.lineTo(bx - hw * 0.52, -hgt * 0.52);
      ctx.lineTo(tipX, -hgt);
    }, 0.5);
  }
  ctx.restore();
}

/** 岩缝里的几丛草：细长三角叶，朝风的方向倒 */
function paintGrass(
  ctx: CanvasRenderingContext2D, x: number, y: number, size: number, random: () => number,
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = '#04080a';
  const blades = 5 + Math.floor(random() * 3);
  for (let i = 0; i < blades; i++) {
    const a = -Math.PI / 2 + (i - blades / 2) * 0.16 + 0.22;
    const len = size * (0.55 + random() * 0.6);
    const bx = (i - blades / 2) * size * 0.09;
    ctx.beginPath();
    ctx.moveTo(bx - size * 0.045, 0);
    ctx.quadraticCurveTo(
      bx + Math.cos(a) * len * 0.5, Math.sin(a) * len * 0.6,
      bx + Math.cos(a) * len, Math.sin(a) * len,
    );
    ctx.quadraticCurveTo(
      bx + Math.cos(a) * len * 0.45 + size * 0.05, Math.sin(a) * len * 0.55,
      bx + size * 0.045, 0,
    );
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/**
 * 前景岩壁：远一层岩脊 + 主岩台 + 岩层纹理 + 崖边古松。
 * `x/y` 是人物站位（岩台顶面就在脚下）。
 */
export function paintCliff(
  ctx: CanvasRenderingContext2D,
  o: { x: number; y: number; w: number; h: number; random: () => number },
): void {
  const { x, y, w, h, random } = o;

  // 远一层岩脊：颜色略浅，把主岩台推到前面
  ctx.fillStyle = '#0a1214';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.25, h);
  ctx.lineTo(x - w * 0.145, y + h * 0.022);
  ctx.lineTo(x - w * 0.088, y - h * 0.014);
  ctx.lineTo(x - w * 0.045, y + h * 0.022);
  ctx.lineTo(x + w * 0.022, y - h * 0.024);
  ctx.lineTo(x + w * 0.078, y + h * 0.03);
  ctx.lineTo(x + w * 0.21, h);
  ctx.closePath();
  ctx.fill();

  // 主岩台
  ctx.fillStyle = '#050a0b';
  ctx.beginPath();
  ctx.moveTo(x - w * 0.19, h);
  ctx.lineTo(x - w * 0.108, y + h * 0.046);
  ctx.lineTo(x - w * 0.072, y + h * 0.012);
  ctx.lineTo(x - w * 0.036, y - h * 0.004);
  ctx.lineTo(x + w * 0.004, y + h * 0.007);
  ctx.lineTo(x + w * 0.042, y - h * 0.002);
  ctx.lineTo(x + w * 0.072, y + h * 0.02);
  ctx.lineTo(x + w * 0.112, y + h * 0.052);
  ctx.lineTo(x + w * 0.175, h);
  ctx.closePath();
  ctx.fill();

  // 岩台顶缘受月光
  rim(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(x - w * 0.108, y + h * 0.046);
    ctx.lineTo(x - w * 0.072, y + h * 0.012);
    ctx.lineTo(x - w * 0.036, y - h * 0.004);
    ctx.lineTo(x + w * 0.004, y + h * 0.007);
    ctx.lineTo(x + w * 0.042, y - h * 0.002);
    ctx.lineTo(x + w * 0.072, y + h * 0.02);
  }, 0.6);

  // 岩层纹理：几道断续的冷灰折线，给岩体一点「石质」
  ctx.strokeStyle = 'rgba(150,176,182,0.075)';
  ctx.lineWidth = 1;
  for (let i = 0; i < 5; i++) {
    const yy = y + h * (0.062 + i * 0.044);
    const inset = i * 0.013;
    ctx.beginPath();
    ctx.moveTo(x - w * (0.105 + inset), yy + random() * 4);
    ctx.lineTo(x - w * 0.02, yy - 3 + random() * 5);
    ctx.lineTo(x + w * (0.085 + inset), yy + 4 + random() * 5);
    ctx.stroke();
  }

  // 崖边石笋 + 岩缝草丛：左端一组、右端一组，把岩台两端「咬」住
  const unit = Math.min(w, h);
  paintRocks(ctx, x - w * 0.128, y + h * 0.056, unit * 0.105);
  paintRocks(ctx, x + w * 0.118, y + h * 0.066, unit * 0.058);
  paintGrass(ctx, x - w * 0.062, y + h * 0.016, unit * 0.016, random);
  paintGrass(ctx, x + w * 0.058, y + h * 0.012, unit * 0.013, random);
}

/**
 * 崖边修士：背身而立，玄黑长袍 + 鼓起的披风 + 飘带 + 垂手长剑。
 *
 * 局部坐标：脚底为原点，y 向上为负，人物净高约 112 单位（发髻顶）。
 * 画法顺序 = 由远及近：身后柔光 → 披风 → 腰带飘带 → 袍身 → 双袖 → 剑 → 头颈 → 发带 → 边缘光。
 */
export function paintHero(ctx: CanvasRenderingContext2D, x: number, y: number, scale: number): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  // 身后柔光：把剪影从暗背景里托出来（否则黑袍会糊进山影）
  const haze = ctx.createRadialGradient(8, -56, 4, 8, -56, 98);
  haze.addColorStop(0, 'rgba(152,176,180,0.17)');
  haze.addColorStop(0.55, 'rgba(120,148,154,0.06)');
  haze.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = haze;
  ctx.fillRect(-110, -170, 240, 220);

  // 脚下贴地的薄雾
  ctx.save();
  ctx.translate(4, -3);
  ctx.scale(1, 0.28);
  const mist = ctx.createRadialGradient(0, 0, 2, 0, 0, 56);
  mist.addColorStop(0, 'rgba(168,186,188,0.20)');
  mist.addColorStop(1, 'rgba(168,186,188,0)');
  ctx.fillStyle = mist;
  ctx.beginPath();
  ctx.arc(0, 0, 56, 0, TAU);
  ctx.fill();
  ctx.restore();

  // ===== 披风：被风从左往右鼓起，末端撕成三道波浪 =====
  const capeGrad = ctx.createLinearGradient(-10, -92, 96, -22);
  capeGrad.addColorStop(0, '#101a1e');
  capeGrad.addColorStop(0.6, '#080e10');
  capeGrad.addColorStop(1, '#040809');
  ctx.fillStyle = capeGrad;
  ctx.beginPath();
  ctx.moveTo(-7, -88);
  ctx.bezierCurveTo(16, -100, 46, -91, 64, -69);
  ctx.bezierCurveTo(74, -57, 86, -47, 97, -30);
  ctx.bezierCurveTo(85, -37, 75, -35, 67, -28);
  ctx.bezierCurveTo(59, -35, 47, -33, 39, -24);
  ctx.bezierCurveTo(31, -31, 22, -29, 14, -22);
  ctx.lineTo(8, -58);
  ctx.closePath();
  ctx.fill();

  // ===== 腰带飘带 =====
  ctx.fillStyle = 'rgba(9,15,17,0.96)';
  ctx.beginPath();
  ctx.moveTo(2, -61);
  ctx.bezierCurveTo(18, -61, 33, -55, 46, -44);
  ctx.bezierCurveTo(33, -51, 18, -55, 3, -56);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(2, -58);
  ctx.bezierCurveTo(14, -55, 25, -48, 32, -37);
  ctx.bezierCurveTo(23, -44, 12, -50, 2, -54);
  ctx.closePath();
  ctx.fill();

  // ===== 袍身：左侧受光，右侧落到近黑 =====
  const robeGrad = ctx.createLinearGradient(-24, -64, 28, -12);
  robeGrad.addColorStop(0, '#131e22');
  robeGrad.addColorStop(0.5, '#080d0f');
  robeGrad.addColorStop(1, '#030607');
  ctx.fillStyle = robeGrad;
  ctx.beginPath();
  ctx.moveTo(-9, -87);
  ctx.bezierCurveTo(-14, -70, -17, -40, -20, -3);
  ctx.quadraticCurveTo(-10, 2, 0, -1);
  ctx.quadraticCurveTo(10, 3, 22, -2);
  ctx.bezierCurveTo(19, -30, 16, -62, 11, -87);
  ctx.quadraticCurveTo(1, -91, -9, -87);
  ctx.closePath();
  ctx.fill();

  // 披风褶：顺着风向的三道折线，让大块面读成「布」而不是一片影
  ctx.strokeStyle = 'rgba(160,190,196,0.085)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(12, -84);
  ctx.bezierCurveTo(28, -84, 44, -74, 56, -58);
  ctx.moveTo(10, -70);
  ctx.bezierCurveTo(26, -68, 40, -58, 52, -42);
  ctx.moveTo(12, -56);
  ctx.bezierCurveTo(22, -52, 32, -46, 40, -36);
  ctx.stroke();

  // 衣褶：两道极淡的受光折线，只在放大时才看得见
  ctx.strokeStyle = 'rgba(168,196,202,0.075)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.moveTo(-4, -70);
  ctx.bezierCurveTo(-7, -50, -9, -30, -11, -8);
  ctx.moveTo(4, -68);
  ctx.bezierCurveTo(7, -48, 10, -28, 13, -8);
  ctx.stroke();

  // ===== 左袖：广袖垂落，袖口被风带起一点 =====
  ctx.fillStyle = '#0c1417';
  ctx.beginPath();
  ctx.moveTo(-7, -86);
  ctx.bezierCurveTo(-18, -82, -26, -68, -31, -50);
  ctx.bezierCurveTo(-26, -44, -19, -43, -14, -46);
  ctx.bezierCurveTo(-12, -58, -9, -72, -5, -82);
  ctx.closePath();
  ctx.fill();

  // ===== 右袖：前伸握剑 =====
  ctx.fillStyle = '#0a1114';
  ctx.beginPath();
  ctx.moveTo(8, -86);
  ctx.bezierCurveTo(18, -84, 27, -77, 32, -66);
  ctx.bezierCurveTo(29, -59, 22, -57, 16, -60);
  ctx.bezierCurveTo(14, -68, 10, -77, 6, -82);
  ctx.closePath();
  ctx.fill();

  // ===== 长剑：斜垂于身侧，剑尖点地 =====
  // 剑身用钢色而不是纯黑：它压在披风前面，纯黑会被披风吃掉，只剩一条孤零零的亮线。
  const bladeGrad = ctx.createLinearGradient(29, -64, 47, -3);
  bladeGrad.addColorStop(0, '#566a6e');
  bladeGrad.addColorStop(0.5, '#33454a');
  bladeGrad.addColorStop(1, '#182327');
  ctx.fillStyle = bladeGrad;
  ctx.beginPath();
  ctx.moveTo(29.0, -64);
  ctx.lineTo(33.2, -64.9);
  ctx.lineTo(47.4, -3);
  ctx.closePath();
  ctx.fill();
  // 剑格 + 剑柄（比剑身暗一档，但比披风亮）
  ctx.strokeStyle = '#1b272b';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(25.2, -64.8);
  ctx.lineTo(37.4, -67.6);
  ctx.stroke();
  ctx.lineWidth = 2.3;
  ctx.beginPath();
  ctx.moveTo(31.2, -66.2);
  ctx.lineTo(27.8, -79.0);
  ctx.stroke();
  // 剑脊一线寒光
  ctx.strokeStyle = 'rgba(226,238,236,0.62)';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.moveTo(29.6, -62.5);
  ctx.lineTo(46.4, -5.5);
  ctx.stroke();

  // ===== 头颈与发髻 =====
  ctx.fillStyle = '#05090a';
  ctx.fillRect(-3, -90, 6, 5);
  ctx.beginPath();
  ctx.arc(0, -97, 8, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(0, -108.5, 3.4, 4.2, 0, 0, TAU);
  ctx.fill();
  // 发簪
  ctx.strokeStyle = 'rgba(201,168,106,0.78)';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-7.6, -110.6);
  ctx.lineTo(7.6, -106.4);
  ctx.stroke();

  // ===== 发带：暗朱红，是整块冷色画面里唯一的一点红 =====
  ctx.fillStyle = 'rgba(104,32,27,0.94)';
  ctx.beginPath();
  ctx.moveTo(2, -109);
  ctx.bezierCurveTo(20, -119, 44, -113, 62, -101);
  ctx.bezierCurveTo(70, -96, 79, -95, 89, -99);
  ctx.bezierCurveTo(80, -91, 69, -91, 60, -95);
  ctx.bezierCurveTo(42, -105, 22, -109, 3, -105);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = 'rgba(86,26,22,0.92)';
  ctx.beginPath();
  ctx.moveTo(3, -106);
  ctx.bezierCurveTo(18, -104, 34, -97, 48, -84);
  ctx.bezierCurveTo(36, -90, 20, -96, 4, -102);
  ctx.closePath();
  ctx.fill();

  // ===== 边缘光：月亮在左上，所有受光边都朝左上 =====
  rim(ctx, () => {
    ctx.beginPath();
    ctx.arc(0, -97, 8, 1.08 * Math.PI, 1.55 * Math.PI);
  }, 0.8);
  rim(ctx, () => {
    ctx.beginPath();
    ctx.arc(0, -108.5, 3.6, 0.95 * Math.PI, 1.6 * Math.PI);
  }, 0.9);
  rim(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-7, -86);
    ctx.bezierCurveTo(-18, -82, -26, -68, -31, -50);
  }, 1);
  rim(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-14.6, -62);
    ctx.bezierCurveTo(-16.5, -44, -18.2, -24, -20, -3);
  }, 0.8);
  rim(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(-7, -88);
    ctx.bezierCurveTo(16, -100, 46, -91, 64, -69);
    ctx.bezierCurveTo(74, -57, 86, -47, 97, -30);
  }, 0.5);
  // 发带受光
  rim(ctx, () => {
    ctx.beginPath();
    ctx.moveTo(2, -109);
    ctx.bezierCurveTo(20, -119, 44, -113, 62, -101);
  }, 0.55);

  ctx.restore();
}
