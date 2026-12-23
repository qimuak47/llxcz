/**
 * 轻量 Web Audio 合成音效（游戏此前无音频模块，零外部音频资源依赖，单文件打包也不会体积膨胀）。
 *
 * 移动端自动播放策略：浏览器要求 AudioContext 必须先由一次用户手势（点按 / 触摸 / 按键）解锁。
 * 模块加载时只注册一次 passive 手势监听去 `resume()`，真正发声全部走用户手势之后的游戏内事件；
 * 若上下文尚未解锁成功则静默放弃本次发声，绝不抛异常影响战斗逻辑。
 */

type AudioCtxClass = typeof AudioContext;

let sharedCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
let echoDelay: DelayNode | null = null;
let gestureBound = false;

function getAudioContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  if (sharedCtx) return sharedCtx;
  const Ctor: AudioCtxClass | undefined =
    window.AudioContext || (window as unknown as { webkitAudioContext?: AudioCtxClass }).webkitAudioContext;
  if (!Ctor) return null;
  try {
    sharedCtx = new Ctor();
    return sharedCtx;
  } catch {
    return null;
  }
}

/** 建立输出总线与山谷回声音色链（一次创建，后续音符共享） */
function ensureOutput(ctx: AudioContext): { dry: GainNode; wet: AudioNode } {
  if (masterGain && echoDelay) {
    return { dry: masterGain, wet: echoDelay };
  }
  const dry = ctx.createGain();
  dry.gain.value = 0.22;
  dry.connect(ctx.destination);

  // 简洁的古寺磬音余韵：一记短回声 + 反馈衰减，不占 CPU 卷积开销
  const delay = ctx.createDelay(1.0);
  delay.delayTime.value = 0.17;
  const feedback = ctx.createGain();
  feedback.gain.value = 0.26;
  const wet = ctx.createGain();
  wet.gain.value = 0.24;

  delay.connect(feedback);
  feedback.connect(delay);
  delay.connect(wet);
  wet.connect(dry);

  masterGain = dry;
  echoDelay = delay;
  return { dry, wet };
}

/** 解锁 AudioContext（在玩家点击/触摸/按键时调用） */
export function unlockGameAudio(): void {
  const ctx = getAudioContext();
  if (ctx && ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
}

function bindAudioUnlockGesture(): void {
  if (gestureBound || typeof window === 'undefined') return;
  gestureBound = true;
  const opts: AddEventListenerOptions = { passive: true, capture: true };
  const onGesture = (): void => { unlockGameAudio(); };
  window.addEventListener('pointerdown', onGesture, opts);
  window.addEventListener('touchstart', onGesture, opts);
  window.addEventListener('keydown', onGesture, opts);
}

bindAudioUnlockGesture();

/** 画一颗带泛音列的磬钟音：基频 + 八度泛音 + 2.76 倍编钟特征泛音，指数余音衰减 */
function scheduleChime(
  ctx: AudioContext, out: AudioNode, freq: number, startAt: number,
  peak: number, decay: number,
): void {
  const partials: Array<[number, number, number]> = [
    [1.0, 1.0, decay],          // 基频：圆润主体，衰减最长
    [2.0, 0.24, decay * 0.55],  // 八度泛音：增加晶莹度
    [2.756, 0.13, decay * 0.24],// 非谐泛音：编钟/玉磬金属敲击特征（短促收掉，不刺耳）
  ];
  for (const [ratio, weight, dur] of partials) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq * ratio, startAt);

    gain.gain.setValueAtTime(0.0001, startAt);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak * weight), startAt + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

    osc.connect(gain);
    gain.connect(out);
    osc.onended = (): void => {
      try { osc.disconnect(); gain.disconnect(); } catch { /* 已断开忽略 */ }
    };
    osc.start(startAt);
    osc.stop(startAt + dur + 0.03);
  }
}

let lastLevelUpSoundAt = 0;

/**
 * 升级音效：五声音阶（宫-商-角-徵-宫）上行琶音编钟磬音 + 低音暖钟垫底。
 * 清澈、明亮、有余韵但不吵闹，连升时自带节流避免叠音刺耳。
 */
export function playLevelUpSound(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (nowMs - lastLevelUpSoundAt < 800) return;
  lastLevelUpSoundAt = nowMs;

  const emit = (): void => {
    try {
      const { dry, wet } = ensureOutput(ctx);
      const t0 = ctx.currentTime + 0.01;
      // 低音暖钟（C3 基频减半压低混响，稳住听感）
      scheduleChime(ctx, dry, 130.81, t0, 0.55, 1.9);
      // 五声上行琶音：C5 宫 → E5 角 → G5 徵 → A5 羽 → C6 高宫
      const notes = [523.25, 659.25, 783.99, 880.0, 1046.5];
      const delays = [0, 0.065, 0.13, 0.20, 0.285];
      const peaks = [0.42, 0.38, 0.36, 0.30, 0.44];
      notes.forEach((f, i) => {
        const t = t0 + delays[i];
        scheduleChime(ctx, dry, f, t, peaks[i], i === notes.length - 1 ? 2.1 : 1.45);
        scheduleChime(ctx, wet, f * 2, t, peaks[i] * 0.22, 0.9); // 进回声通道的一点高八度亮星泛音
      });
    } catch {
      /* 音频不可用时不影响升级流程 */
    }
  };

  if (ctx.state === 'running') {
    emit();
  } else {
    ctx.resume().then(() => {
      if (ctx.state === 'running') emit();
    }).catch(() => {});
  }
}
