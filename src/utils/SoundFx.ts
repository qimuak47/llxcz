/**
 * 轻量 Web Audio 合成音效（游戏此前无音频模块，零外部音频资源依赖，单文件打包也不会体积膨胀）。
 *
 * 移动端自动播放策略：浏览器要求 AudioContext 必须先由一次用户手势（点按 / 触摸 / 按键）解锁。
 * 模块加载时只注册一次 passive 手势监听去 `resume()`，真正发声全部走用户手势之后的游戏内事件；
 * 若上下文尚未解锁成功则静默放弃本次发声，绝不抛异常影响战斗逻辑。
 */

type AudioCtxClass = typeof AudioContext;

import { getGameSettings, onGameSettingsChange } from '../systems/GameSettings';
import { SoundThrottle, hitPitchMultiplier } from './SoundThrottle';

let sharedCtx: AudioContext | null = null;
let masterGain: GainNode | null = null;
/** 用户音量/静音独立一级总线：dry(0.22) 与 wet 先汇入混音母线，再统一乘用户音量到扬声器 */
let userGain: GainNode | null = null;

function effectiveUserVolume(): number {
  const s = getGameSettings();
  return s.muted ? 0 : s.volume;
}

function applyUserVolume(): void {
  if (!userGain || !sharedCtx) return;
  try { userGain.gain.setTargetAtTime(effectiveUserVolume(), sharedCtx.currentTime, 0.015); } catch { /* 上下文已关闭 */ }
}

onGameSettingsChange(() => applyUserVolume());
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
  userGain = ctx.createGain();
  userGain.gain.value = effectiveUserVolume();
  dry.connect(userGain);
  userGain.connect(ctx.destination);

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
  if (getGameSettings().muted) return;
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

/** 滤波白噪声爆发（开袋金砂炸开 / 宝箱破封的冲击质感），带频扫与包络自动收尾释放节点 */
function scheduleNoiseBurst(
  ctx: AudioContext, out: AudioNode, startAt: number,
  dur: number, peak: number, freqFrom: number, freqTo: number,
  filterType: BiquadFilterType = 'bandpass',
): void {
  const len = Math.max(1, Math.floor(ctx.sampleRate * (dur + 0.05)));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < len; i++) ch[i] = Math.random() * 2 - 1;

  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = filterType;
  filter.Q.value = 0.85;
  filter.frequency.setValueAtTime(freqFrom, startAt);
  filter.frequency.exponentialRampToValueAtTime(Math.max(40, freqTo), startAt + dur);

  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);

  src.connect(filter);
  filter.connect(gain);
  gain.connect(out);
  src.onended = (): void => {
    try { src.disconnect(); filter.disconnect(); gain.disconnect(); } catch { /* 已断开忽略 */ }
  };
  src.start(startAt);
  src.stop(startAt + dur + 0.04);
}

/** 正弦低音鼓击（落袋闷响 / 开袋低频冲击） */
function scheduleKick(
  ctx: AudioContext, out: AudioNode, startAt: number,
  fFrom: number, fTo: number, dur: number, peak: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(fFrom, startAt);
  osc.frequency.exponentialRampToValueAtTime(fTo, startAt + dur * 0.85);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
  osc.connect(gain);
  gain.connect(out);
  osc.onended = (): void => {
    try { osc.disconnect(); gain.disconnect(); } catch { /* 已断开忽略 */ }
  };
  osc.start(startAt);
  osc.stop(startAt + dur + 0.03);
}

let lastHeavenSoundAt = 0;

/**
 * 天品法宝掉落音效：与 `playTreasureBagOpen` 时间轴逐拍对齐的「蓄力 → 破封 → 仙宝现世」三段式。
 *
 * - 0.00s 落袋：低音鼓击 + 暖钟垫底，袋子落定的份量感；
 * - 0.36~0.85s 摇袋蓄力：上行滑音 + 4 颗渐亮五声磬音，吊起期待；
 * - 0.90s 开袋爆发：金砂噪声炸开 + 大三和弦钟磬齐鸣 + 宫商角徵羽高宫六音冲刺琶音，
 *   尾音落在开袋图标停稳（约 1.28s）时，长余音进山谷回声，收束辉煌不刺耳。
 */
export function playHeavenTreasureSound(): void {
  if (getGameSettings().muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const nowMs = typeof performance !== 'undefined' ? performance.now() : Date.now();
  if (nowMs - lastHeavenSoundAt < 1500) return;
  lastHeavenSoundAt = nowMs;

  const emit = (): void => {
    try {
      const { dry, wet } = ensureOutput(ctx);
      const t0 = ctx.currentTime + 0.01;

      // ① 落袋（0.00s）
      scheduleKick(ctx, dry, t0, 175, 58, 0.24, 0.6);
      scheduleChime(ctx, dry, 130.81, t0, 0.32, 1.8);

      // ② 摇袋蓄力（0.36~0.88s）：上行滑音 + 渐亮四连磬（与 130ms 抖动节拍呼应）
      const riser = ctx.createOscillator();
      const riserGain = ctx.createGain();
      riser.type = 'triangle';
      riser.frequency.setValueAtTime(220, t0 + 0.34);
      riser.frequency.exponentialRampToValueAtTime(880, t0 + 0.88);
      riserGain.gain.setValueAtTime(0.0001, t0 + 0.34);
      riserGain.gain.exponentialRampToValueAtTime(0.11, t0 + 0.87);
      riserGain.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.9);
      riser.connect(riserGain);
      riserGain.connect(dry);
      riser.onended = (): void => {
        try { riser.disconnect(); riserGain.disconnect(); } catch { /* 已断开忽略 */ }
      };
      riser.start(t0 + 0.34);
      riser.stop(t0 + 0.92);

      const chargeNotes: Array<[number, number, number]> = [
        [0.36, 880, 0.16], [0.49, 1046.5, 0.19], [0.62, 1174.66, 0.22], [0.75, 1318.5, 0.26],
      ];
      for (const [off, f, pk] of chargeNotes) {
        scheduleChime(ctx, dry, f, t0 + off, pk, 0.32);
      }

      // ③ 破封开袋（0.90s）：低频冲击 + 金砂亮爆 + 和弦钟磬
      scheduleKick(ctx, dry, t0 + 0.9, 140, 44, 0.32, 0.85);
      scheduleNoiseBurst(ctx, dry, t0 + 0.9, 0.42, 0.5, 4200, 900);
      scheduleChime(ctx, dry, 261.63, t0 + 0.9, 0.45, 2.2); // C4 厚底
      const chord = [523.25, 659.25, 783.99, 987.77]; // C5 E5 G5 B5 明亮大九和弦色彩
      chord.forEach((f, i) => {
        scheduleChime(ctx, dry, f, t0 + 0.9 + i * 0.012, 0.32, 2.3);
        scheduleChime(ctx, wet, f * 2, t0 + 0.91 + i * 0.012, 0.08, 1.4);
      });

      // ④ 仙宝现世琶音：C5 D5 E5 G5 A5 C6，最后一音高宫在图标停稳（约 1.26s）前后亮出并留长余音
      const run: Array<[number, number, number]> = [
        [0.91, 523.25, 0.30], [0.965, 587.33, 0.30], [1.02, 659.25, 0.32],
        [1.075, 783.99, 0.34], [1.13, 880.0, 0.34],
      ];
      for (const [off, f, pk] of run) {
        scheduleChime(ctx, dry, f, t0 + off, pk, 1.1);
        scheduleChime(ctx, wet, f * 2, t0 + off, pk * 0.2, 0.8);
      }
      // 终音高宫 C6 + 上方五度 G6 星光点缀
      scheduleChime(ctx, dry, 1046.5, t0 + 1.2, 0.48, 2.7);
      scheduleChime(ctx, dry, 783.99, t0 + 1.24, 0.26, 2.3);
      scheduleChime(ctx, wet, 2093.0, t0 + 1.2, 0.11, 1.6);
      scheduleChime(ctx, wet, 3136.0, t0 + 1.26, 0.06, 1.4);
    } catch {
      /* 音频不可用时静默降级，绝不影响开袋与掉落逻辑 */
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

// ============================================================================
// 批次 C：六类高频/反馈合成音效（统一走 ensureOutput 的 dry/wet → masterGain → userGain 链，
// 自动继承 GameSettings 的主音量与静音；各类别经 SoundThrottle 限频，不叠振幅只微调音高）
// ============================================================================

const sfxThrottle = new SoundThrottle();

/** 通用包络音（三角波/正弦/锯齿），指数下滑频与音量，结束时释放节点 */
function scheduleTone(
  ctx: AudioContext, out: AudioNode, startAt: number,
  type: OscillatorType, fFrom: number, fTo: number, dur: number, peak: number,
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(Math.max(20, fFrom), startAt);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, fTo), startAt + dur * 0.9);
  gain.gain.setValueAtTime(0.0001, startAt);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), startAt + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, startAt + dur);
  osc.connect(gain);
  gain.connect(out);
  osc.onended = (): void => {
    try { osc.disconnect(); gain.disconnect(); } catch { /* 已断开 */ }
  };
  osc.start(startAt);
  osc.stop(startAt + dur + 0.03);
}

function runIfAudioReady(emit: (ctx: AudioContext) => void): void {
  if (getGameSettings().muted) return;
  const ctx = getAudioContext();
  if (!ctx) return;
  const wrapped = (): void => {
    if (getGameSettings().muted) return;
    try { emit(ctx); } catch { /* 音频设备异常静默降级 */ }
  };
  if (ctx.state === 'running') wrapped();
  else ctx.resume().then(() => { if (ctx.state === 'running') wrapped(); }).catch(() => {});
}

function nowPerfMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/** 普攻/法术命中（≥40ms 节流）：40ms 低通噪声 + 三角波短击，多怪同帧只微调音高不加振幅 */
export function playHitSound(): void {
  const chk = sfxThrottle.check('hit', nowPerfMs());
  if (!chk.pass) return;
  const pitch = hitPitchMultiplier(chk.count);
  runIfAudioReady((ctx) => {
    const { dry } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.004;
    scheduleNoiseBurst(ctx, dry, t0, 0.04, 0.20, 1700 * pitch, 650 * pitch, 'lowpass');
    scheduleTone(ctx, dry, t0, 'triangle', 190 * pitch, 92 * pitch, 0.045, 0.26);
  });
}

/** 击杀确认（≥70ms 节流）：90ms 下行扫频 + 轻噪声点 */
export function playKillSound(): void {
  const chk = sfxThrottle.check('kill', nowPerfMs());
  if (!chk.pass) return;
  const pitch = 0.95 + ((chk.count % 4) * 0.035);
  runIfAudioReady((ctx) => {
    const { dry } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.004;
    scheduleTone(ctx, dry, t0, 'triangle', 330 * pitch, 108 * pitch, 0.09, 0.28);
    scheduleNoiseBurst(ctx, dry, t0, 0.065, 0.11, 1300, 420, 'lowpass');
  });
}

/** 玩家真实受击（最高优先重低音，≥110ms 节流）：120ms 重低音冲击 */
export function playPlayerHurtSound(): void {
  const chk = sfxThrottle.check('hurt', nowPerfMs());
  if (!chk.pass) return;
  runIfAudioReady((ctx) => {
    const { dry } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.004;
    scheduleKick(ctx, dry, t0, 132, 40, 0.13, 0.95);
    scheduleNoiseBurst(ctx, dry, t0, 0.11, 0.32, 850, 180, 'lowpass');
  });
}

/** UI 点击 / 购买金石声（≥45ms 节流）：点击 30ms 磬音轻点；购买双音金石 */
export function playUiClickSound(buy = false): void {
  const chk = sfxThrottle.check('ui', nowPerfMs());
  if (!chk.pass) return;
  runIfAudioReady((ctx) => {
    const { dry } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.004;
    if (buy) {
      scheduleChime(ctx, dry, 1046.5, t0, 0.26, 0.22);
      scheduleChime(ctx, dry, 1567.98, t0 + 0.045, 0.24, 0.28);
      scheduleKick(ctx, dry, t0, 200, 90, 0.07, 0.2);
    } else {
      scheduleChime(ctx, dry, 1318.5, t0, 0.15, 0.05);
      scheduleChime(ctx, dry, 1975.5, t0, 0.07, 0.035);
    }
  });
}

/** 天劫 / 强敌降临泛音警钟（≥2.5s 节流）：两记低钟叠八度泛音并进山谷回声 */
export function playWarningBellSound(): void {
  const chk = sfxThrottle.check('bell', nowPerfMs());
  if (!chk.pass) return;
  runIfAudioReady((ctx) => {
    const { dry, wet } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.01;
    for (const off of [0, 0.3]) {
      scheduleChime(ctx, dry, 220, t0 + off, 0.42, 1.65);
      scheduleChime(ctx, dry, 110, t0 + off, 0.26, 1.4);
      scheduleChime(ctx, wet, 440, t0 + off, 0.14, 1.1);
    }
  });
}

/** 天劫 30s 警戒线每秒心跳鼓点（≥1000ms 节流，服从静音/音量）：双跳低频鼓「咚-咚」 */
export function playTribulationHeartbeatSound(): void {
  const chk = sfxThrottle.check('heartbeat', nowPerfMs());
  if (!chk.pass) return;
  runIfAudioReady((ctx) => {
    const { dry } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.006;
    scheduleKick(ctx, dry, t0, 84, 36, 0.16, 0.62);
    scheduleKick(ctx, dry, t0 + 0.19, 72, 32, 0.17, 0.44);
    scheduleNoiseBurst(ctx, dry, t0, 0.06, 0.08, 420, 140, 'lowpass');
  });
}

/** 法术进化 / 首次满层专属上扬音（≥600ms 节流）：五声音阶上行磬音叠山谷泛音 */
export function playSpellMilestoneSound(isEvolve = true): void {
  const chk = sfxThrottle.check('evolve', nowPerfMs());
  if (!chk.pass) return;
  runIfAudioReady((ctx) => {
    const { dry, wet } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.008;
    // 宫调五声上行：C5 D5 E5 G5（进化四音推至顶，满层三音收束）
    const notes = isEvolve ? [523.25, 587.33, 659.25, 783.99] : [523.25, 659.25, 783.99];
    notes.forEach((freq, i) => {
      const at = t0 + i * 0.068;
      const peak = 0.19 + i * 0.025;
      scheduleChime(ctx, dry, freq, at, peak, 0.55);
      scheduleChime(ctx, wet, freq * 2, at, 0.06, 0.45);
    });
    if (isEvolve) scheduleChime(ctx, wet, 1046.5, t0 + 0.27, 0.12, 0.9);
  });
}

/** 氪命爆种（≥400ms 节流）：低频蓄力上扬 + 低频爆发鼓点 */
export function playBurstSound(): void {
  const chk = sfxThrottle.check('burst', nowPerfMs());
  if (!chk.pass) return;
  runIfAudioReady((ctx) => {
    const { dry, wet } = ensureOutput(ctx);
    const t0 = ctx.currentTime + 0.008;
    scheduleTone(ctx, dry, t0, 'sawtooth', 88, 330, 0.26, 0.16);
    scheduleTone(ctx, dry, t0, 'triangle', 110, 440, 0.26, 0.28);
    scheduleKick(ctx, dry, t0 + 0.25, 150, 38, 0.32, 0.85);
    scheduleNoiseBurst(ctx, dry, t0 + 0.25, 0.24, 0.3, 2200, 320, 'lowpass');
    scheduleChime(ctx, wet, 523.25, t0 + 0.25, 0.2, 0.9);
  });
}
