/**
 * 真机诊断埋点（阶段一验收用，桌面浏览器下只做轻量记录、不启动采样循环）
 *
 * 目标：真机调试时用一份报告说清楚「跑在什么环境、渲染器是谁、启动各阶段多久、
 * 帧率/掉帧怎么样、有没有内存告警、触控有没有进来、存档读写多快多大、有没有报错」。
 *
 * 使用方式（真机调试 Console 或桌面浏览器 Console）：
 *   __llxczDiag.report()          // 打印并返回完整中文诊断报告
 *   __llxczDiag.summaryObject()   // 结构化对象，便于复制/上报
 *   __llxczDiag.mark('自定义节点') // 手动打一个时间点
 *   __llxczDiag.report(false)     // 只返回文本、不打印
 *
 * 自动日志（仅小游戏环境）：
 *   - 启动里程碑、场景切换：一次性 `[diag] ...` 行（同时写入 wx.getRealtimeLogManager）
 *   - 每约 5 秒一条紧凑状态行 `[diag] t=..s scene=.. fps=.. ...`
 *   - 内存告警 / 未捕获错误：立即 `[diag] !! ...`
 */

import Phaser from 'phaser';
import { GAME_VERSION } from '../version';
import { RENDER_SCALE } from '../utils/render';
import { getSafeAreaInsets } from '../utils/safeArea';

declare const wx: any;
declare const GameGlobal: any;

type RendererName = 'WEBGL' | 'CANVAS' | 'HEADLESS' | 'UNKNOWN';
type StorageOp = 'load' | 'save' | 'remove';

interface TimelineMap {
  [name: string]: number;
}

interface ScenePoint {
  t: number;
  scenes: string;
}

interface MemoryWarningPoint {
  t: number;
  level: number;
}

interface TouchSample {
  kind: string;
  x: number;
  y: number;
  count: number;
  t: number;
}

interface SafeAreaDiag {
  raw: { left: number; top: number; right: number; bottom: number; width: number; height: number } | null;
  insets: { top: number; right: number; bottom: number; left: number } | null;
  computed: { top: number; right: number; bottom: number; left: number };
}

/** 取全局宿主：小游戏优先 GameGlobal（与真机 Console 同一个全局对象），其次 globalThis / window */
function getHostGlobal(): any {
  try {
    if (typeof GameGlobal !== 'undefined' && GameGlobal) return GameGlobal;
  } catch {
    /* ignore */
  }
  try {
    if (typeof globalThis !== 'undefined' && globalThis) return globalThis;
  } catch {
    /* ignore */
  }
  try {
    if (typeof window !== 'undefined' && window) return window;
  } catch {
    /* ignore */
  }
  return {};
}

function getWx(): any {
  try {
    if (typeof wx !== 'undefined' && wx) return wx;
  } catch {
    /* ignore */
  }
  try {
    const g = getHostGlobal();
    if (g.__wxMainCanvas && g.wx) return g.wx;
  } catch {
    /* ignore */
  }
  return null;
}

function safeCall<T>(fn: () => T, fallback: T): T {
  try {
    const v = fn();
    return v === undefined || v === null ? fallback : v;
  } catch {
    return fallback;
  }
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function formatDateTime(d: Date): string {
  return (
    `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ` +
    `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  );
}

class GameDiagnostics {
  /** 业务 bundle 求值时的时间戳 */
  private readonly wallStart = Date.now();
  /** 适配层启动时间（scripts/minigame/adapter.js 写在 GameGlobal.__wxAdapterStart） */
  private readonly adapterStart: number | null = (() => {
    try {
      const v = getHostGlobal().__wxAdapterStart;
      return typeof v === 'number' ? v : null;
    } catch {
      return null;
    }
  })();
  private readonly wx = getWx();
  /** 仅小游戏环境启动采样循环与自动日志，桌面端不受影响 */
  private readonly enabled = !!this.wx;

  private game: Phaser.Game | null = null;
  private attached = false;

  private timeline: TimelineMap = {};
  private env: Record<string, unknown> = {};
  private safe: SafeAreaDiag = {
    raw: null,
    insets: null,
    computed: { top: 0, right: 0, bottom: 0, left: 0 },
  };

  private rendererName: RendererName = 'UNKNOWN';
  private rendererType = -1;
  private phaserVersion = '';
  private canvasSize = { w: 0, h: 0, cssW: '', cssH: '' };

  // FPS / 掉帧
  private rafId: number | null = null;
  private frameCount = 0;
  private lastFrameTs: number | null = null;
  private secFrames = 0;
  private secStart = 0;
  private fpsSamples: number[] = [];
  private worstFrameMs = 0;
  private jank50 = 0;
  private jank100 = 0;
  private lastLogTs = 0;
  private paused = false;

  // 场景轨迹
  private currentScenes = '';
  private sceneHistory: ScenePoint[] = [];

  // 内存 / 错误
  private memoryWarnings: MemoryWarningPoint[] = [];
  private hasTriggerGC = false;
  private errors: string[] = [];

  // 触控
  private touches = { start: 0, move: 0, end: 0, cancel: 0, maxConcurrent: 0 };
  private firstTouch: { x: number; y: number } | null = null;
  private touchSamples: TouchSample[] = [];

  // 存储
  private storage = {
    loads: 0,
    saves: 0,
    removes: 0,
    lastSaveBytes: 0,
    maxSaveBytes: 0,
    maxSaveMs: 0,
    maxLoadMs: 0,
    errors: 0,
    lastError: '',
  };

  constructor() {
    if (!this.wx) return;
    this.mark('bundle');
    this.collectEnv();
    this.bindWxHooks();
    this.bindLifecycle();
    this.bindTouch();
  }

  // ==================== 对外 API ====================

  /** 单调递增的毫秒数（用于存储读写耗时等短区间计时） */
  now(): number {
    try {
      if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
        return performance.now();
      }
    } catch {
      /* ignore */
    }
    return Date.now();
  }

  /** 距适配层（或业务 bundle）启动的毫秒数 */
  elapsed(): number {
    return Date.now() - (this.adapterStart ?? this.wallStart);
  }

  /** 打一个启动/流程时间点（同名只记第一次） */
  mark(name: string): void {
    if (this.timeline[name] !== undefined) return;
    this.timeline[name] = this.elapsed();
  }

  /** 挂到 Phaser.Game 上：记录渲染器、首帧、场景切换、启动 FPS 采样 */
  attach(game: Phaser.Game): void {
    if (this.attached) return;
    this.attached = true;
    this.game = game;
    this.mark('game-created');

    if (!this.enabled) return;

    const events = (game as unknown as { events?: Phaser.Events.EventEmitter }).events;
    const onReady = (): void => {
      this.captureRenderer();
      this.mark('ready');
      this.logLine(
        `[diag] ready renderer=${this.rendererName}(${this.rendererType}) phaser=${this.phaserVersion} ` +
          `canvas=${this.canvasSize.w}x${this.canvasSize.h} window=${String(this.env.windowWidth)}x${String(this.env.windowHeight)} ` +
          `dpr=${String(this.env.pixelRatio)} renderScale=${RENDER_SCALE} +${Math.round(this.elapsed())}ms`,
      );
    };
    const onFirstRender = (): void => {
      this.captureRenderer();
      this.mark('first-render');
      this.logLine(
        `[diag] first-render renderer=${this.rendererName} canvas=${this.canvasSize.w}x${this.canvasSize.h} ` +
          `+${Math.round(this.elapsed())}ms`,
      );
    };

    if (events) {
      if ((game as unknown as { isBooted?: boolean }).isBooted) {
        onReady();
      } else {
        events.once(Phaser.Core.Events.READY, onReady);
      }
      events.once(Phaser.Core.Events.POST_RENDER, onFirstRender);
    } else {
      onReady();
    }
    this.startLoop();
  }

  /** 存档等读写埋点（SaveSystem 调用） */
  recordStorage(op: StorageOp, bytes: number, ms: number, ok: boolean, error?: string): void {
    const st = this.storage;
    if (op === 'load') {
      st.loads++;
      if (ms > st.maxLoadMs) st.maxLoadMs = ms;
    } else if (op === 'save') {
      st.saves++;
      st.lastSaveBytes = bytes;
      if (bytes > st.maxSaveBytes) st.maxSaveBytes = bytes;
      if (ms > st.maxSaveMs) st.maxSaveMs = ms;
    } else {
      st.removes++;
    }
    if (!ok) {
      st.errors++;
      st.lastError = `${op}: ${error ?? 'unknown'}${bytes ? ` (${bytes}B)` : ''}`;
      this.logLine(`[diag] !! storage ${op} 失败: ${error ?? 'unknown'}${bytes ? ` (${bytes}B)` : ''}`);
    }
  }

  /** 结构化诊断快照 */
  summaryObject(): Record<string, unknown> {
    this.captureRenderer();
    if (!this.currentScenes) this.pollScenes();
    const fps = this.fpsStats();
    return {
      version: GAME_VERSION,
      generatedAt: new Date().toISOString(),
      elapsedMs: Math.round(this.elapsed()),
      env: { ...this.env },
      renderer: {
        name: this.rendererName,
        type: this.rendererType,
        phaserVersion: this.phaserVersion,
        canvasWidth: this.canvasSize.w,
        canvasHeight: this.canvasSize.h,
        cssWidth: this.canvasSize.cssW,
        cssHeight: this.canvasSize.cssH,
        renderScale: RENDER_SCALE,
      },
      safeArea: {
        wxRaw: this.safe.raw,
        wxInsets: this.safe.insets,
        computedByEnv: this.safe.computed,
      },
      timelineMs: { ...this.timeline },
      fps: {
        ...fps,
        worstFrameMs: Math.round(this.worstFrameMs),
        jankOver50ms: this.jank50,
        jankOver100ms: this.jank100,
      },
      scenes: [...this.sceneHistory],
      memory: {
        warnings: [...this.memoryWarnings],
        triggerGCAvailable: this.hasTriggerGC,
      },
      touch: {
        ...this.touches,
        firstTouch: this.firstTouch ? { ...this.firstTouch } : null,
        samples: [...this.touchSamples],
      },
      storage: { ...this.storage },
      errors: [...this.errors],
    };
  }

  /** 打印并返回一份中文诊断报告（真机调试 Console 里调用 __llxczDiag.report()） */
  report(log = true): string {
    this.captureRenderer();
    if (!this.currentScenes) this.pollScenes();
    const fps = this.fpsStats();
    const e = this.env as Record<string, any>;
    const lines: string[] = [];

    lines.push(`[llxcz-diag] ===== 老雷幸存者 诊断报告 (${GAME_VERSION}) =====`);
    lines.push(`时间: ${formatDateTime(new Date())} | 已运行: ${(this.elapsed() / 1000).toFixed(1)}s`);
    lines.push(
      `环境: platform=${e.platform || '?'} system=${e.system || '?'} model=${e.model || '?'} brand=${e.brand || '?'}`,
    );
    lines.push(
      `版本: 基础库=${e.sdkVersion || '?'} 微信=${e.wechatVersion || '?'} benchmarkLevel=${e.benchmarkLevel ?? '?'}`,
    );
    lines.push(
      `窗口: ${e.windowWidth ?? '?'}x${e.windowHeight ?? '?'} @${e.pixelRatio ?? '?'}x | ` +
        `screen=${e.screenWidth ?? '?'}x${e.screenHeight ?? '?'} | statusBar=${e.statusBarHeight ?? '?'} | RENDER_SCALE=${RENDER_SCALE}`,
    );
    lines.push(
      `渲染器: ${this.rendererName}(${this.rendererType}) | Phaser ${this.phaserVersion || '?'} | ` +
        `canvas=${this.canvasSize.w}x${this.canvasSize.h} css=${this.canvasSize.cssW || '?'}×${this.canvasSize.cssH || '?'} ` +
        `(WebGL 应为 2，Canvas 为 1)`,
    );

    const raw = this.safe.raw;
    const ins = this.safe.insets;
    const comp = this.safe.computed;
    lines.push(
      `安全区: wxSafeArea=${raw ? `left=${raw.left} top=${raw.top} right=${raw.right} bottom=${raw.bottom} (${raw.width}x${raw.height})` : '无'} | ` +
        `wxInsets=${ins ? `top=${ins.top} right=${ins.right} bottom=${ins.bottom} left=${ins.left}` : '无'} | ` +
        `页面env=${comp.top}/${comp.right}/${comp.bottom}/${comp.left}`,
    );

    const tlKeys = Object.keys(this.timeline);
    const tlText = tlKeys.length
      ? tlKeys.map((k) => `${k}=${Math.round(this.timeline[k])}ms`).join(' ')
      : '(无)';
    lines.push(`启动时间线: ${tlText}`);

    lines.push(
      `FPS: 当前=${fps.current ?? '-'} 近10s均=${fps.avgRecent ?? '-'} 最低=${fps.min ?? '-'} 最高=${fps.max ?? '-'} 样本=${fps.samples}s | ` +
        `最差帧=${this.worstFrameMs.toFixed(0)}ms >50ms=${this.jank50}次 >100ms=${this.jank100}次`,
    );

    const sceneText = this.sceneHistory.length
      ? this.sceneHistory.map((s) => `${s.scenes}@${Math.round(s.t)}ms`).join(' → ')
      : this.currentScenes || '(未采集)';
    lines.push(`场景轨迹: ${sceneText}`);

    const mw = this.memoryWarnings;
    lines.push(
      `内存: 告警=${mw.length}次${mw.length ? ` [${mw.map((w) => `L${w.level}@${Math.round(w.t)}ms`).join(', ')}]` : ''} | ` +
        `triggerGC=${this.hasTriggerGC ? '可用' : '不可用'}`,
    );

    const t = this.touches;
    lines.push(
      `触控: start=${t.start} move=${t.move} end=${t.end} cancel=${t.cancel} 最大同时=${t.maxConcurrent} | ` +
        `首触点=${this.firstTouch ? `(${Math.round(this.firstTouch.x)},${Math.round(this.firstTouch.y)}) 窗口=${e.windowWidth ?? '?'}x${e.windowHeight ?? '?'}` : '无'}`,
    );

    const st = this.storage;
    lines.push(
      `存储: load=${st.loads} save=${st.saves} 最近存档=${st.lastSaveBytes}B 最大=${st.maxSaveBytes}B ` +
        `写最大=${st.maxSaveMs.toFixed(1)}ms 读最大=${st.maxLoadMs.toFixed(1)}ms 错误=${st.errors}` +
        `${st.lastError ? ` (${st.lastError})` : ''}`,
    );

    lines.push(
      `错误: ${this.errors.length} 条${this.errors.length ? ` → ${this.errors.slice(-3).join(' | ')}` : ''}`,
    );

    const text = lines.join('\n');
    if (log) {
      this.logLine(text);
      this.realtime(text);
    }
    return text;
  }

  // ==================== 环境信息 ====================

  private collectEnv(): void {
    const w = this.wx;
    const win = safeCall<any>(() => (w.getWindowInfo ? w.getWindowInfo() : null), {});
    const dev = safeCall<any>(() => (w.getDeviceInfo ? w.getDeviceInfo() : null), {});
    const sys = safeCall<any>(() => (w.getSystemInfoSync ? w.getSystemInfoSync() : null), {});

    const windowWidth = Number(win.windowWidth ?? sys.windowWidth ?? 0);
    const windowHeight = Number(win.windowHeight ?? sys.windowHeight ?? 0);
    const screenWidth = Number(win.screenWidth ?? sys.screenWidth ?? windowWidth);
    const screenHeight = Number(win.screenHeight ?? sys.screenHeight ?? windowHeight);

    this.env = {
      platform: dev.platform ?? sys.platform ?? '',
      system: dev.system ?? sys.system ?? '',
      model: dev.model ?? sys.model ?? '',
      brand: dev.brand ?? sys.brand ?? '',
      sdkVersion: sys.SDKVersion ?? win.SDKVersion ?? '',
      wechatVersion: sys.version ?? '',
      benchmarkLevel: sys.benchmarkLevel ?? (dev as Record<string, unknown>).benchmarkLevel ?? null,
      windowWidth,
      windowHeight,
      pixelRatio: Number(win.pixelRatio ?? sys.pixelRatio ?? 1),
      screenWidth,
      screenHeight,
      statusBarHeight: Number(win.statusBarHeight ?? sys.statusBarHeight ?? 0),
    };

    // 安全区诊断：wx.getWindowInfo().safeArea 是原屏坐标系（竖屏正方向），这里只做记录，供阶段二正式适配参考
    const sa = win.safeArea ?? sys.safeArea;
    const computed = getSafeAreaInsets();
    if (sa && typeof sa === 'object') {
      const left = Number(sa.left ?? 0);
      const top = Number(sa.top ?? 0);
      const right = Number(sa.right ?? 0);
      const bottom = Number(sa.bottom ?? 0);
      const saW = Number(sa.width ?? Math.max(0, right - left));
      const saH = Number(sa.height ?? Math.max(0, bottom - top));
      this.safe = {
        raw: { left, top, right, bottom, width: saW, height: saH },
        insets: {
          top: Math.max(0, top),
          bottom: Math.max(0, windowHeight - bottom),
          left: Math.max(0, left),
          right: Math.max(0, windowWidth - right),
        },
        computed: { ...computed },
      };
    } else {
      this.safe = { raw: null, insets: null, computed: { ...computed } };
    }
  }

  // ==================== 事件绑定 ====================

  private bindWxHooks(): void {
    const w = this.wx;
    const on = (name: string, cb: (arg: any) => void): void => {
      try {
        if (typeof w[name] === 'function') w[name](cb);
      } catch {
        /* ignore */
      }
    };

    this.hasTriggerGC = safeCall<boolean>(() => typeof w.triggerGC === 'function', false);

    on('onMemoryWarning', (res: any) => {
      const level = Number(res?.level ?? 0);
      const point = { t: this.elapsed(), level };
      this.memoryWarnings.push(point);
      const msg = `[diag] !! memory warning level=${level} t=${Math.round(point.t)}ms (累计 ${this.memoryWarnings.length} 次)`;
      this.logLine(msg);
      this.realtime(msg);
    });

    on('onError', (res: any) => {
      const message = String(res?.message ?? res ?? 'unknown');
      const stack = String(res?.stack ?? '');
      const entry = `${message}${stack ? ` @ ${stack.split('\n')[0]}` : ''}`;
      this.errors.push(entry.slice(0, 400));
      const msg = `[diag] !! wx.onError: ${entry.slice(0, 300)}`;
      this.logLine(msg);
      this.realtime(msg);
    });

    on('onUnhandledRejection', (res: any) => {
      const reason = res?.reason;
      const message = String(reason?.message ?? reason ?? 'unhandled rejection');
      this.errors.push(`unhandledRejection: ${message}`.slice(0, 400));
      const msg = `[diag] !! unhandledRejection: ${message.slice(0, 300)}`;
      this.logLine(msg);
      this.realtime(msg);
    });
  }

  private bindLifecycle(): void {
    // 适配层把 wx.onShow/onHide 转成 window 的 focus/blur 事件，这里避免重复注册 wx 回调
    try {
      if (typeof window !== 'undefined' && typeof (window as any).addEventListener === 'function') {
        (window as any).addEventListener('blur', () => {
          this.paused = true;
        });
        (window as any).addEventListener('focus', () => {
          this.paused = false;
          this.lastFrameTs = null;
          this.secFrames = 0;
          this.secStart = 0;
        });
      }
    } catch {
      /* ignore */
    }
  }

  private bindTouch(): void {
    const record = (kind: 'start' | 'move' | 'end' | 'cancel', ev: any): void => {
      if (kind === 'start') this.touches.start++;
      else if (kind === 'move') this.touches.move++;
      else if (kind === 'end') this.touches.end++;
      else this.touches.cancel++;

      const list = ev?.changedTouches ?? ev?.touches ?? [];
      const count = Number(ev?.touches?.length ?? list.length ?? 0);
      if (count > this.touches.maxConcurrent) this.touches.maxConcurrent = count;

      const first = list && list[0];
      if (first) {
        const x = Number(first.pageX ?? first.clientX ?? 0);
        const y = Number(first.pageY ?? first.clientY ?? 0);
        if (!this.firstTouch && kind === 'start') {
          this.firstTouch = { x, y };
        }
        // 只留少量样本，避免每帧 move 堆积
        if (kind !== 'move' && this.touchSamples.length < 12) {
          this.touchSamples.push({ kind, x, y, count, t: this.elapsed() });
        } else if (kind === 'move' && this.touchSamples.length < 12 && this.touchSamples[this.touchSamples.length - 1]?.kind !== 'move') {
          this.touchSamples.push({ kind, x, y, count, t: this.elapsed() });
        }
      }
    };

    let bound = false;
    try {
      if (typeof window !== 'undefined' && typeof (window as any).addEventListener === 'function') {
        (window as any).addEventListener('touchstart', (ev: any) => record('start', ev));
        (window as any).addEventListener('touchmove', (ev: any) => record('move', ev));
        (window as any).addEventListener('touchend', (ev: any) => record('end', ev));
        (window as any).addEventListener('touchcancel', (ev: any) => record('cancel', ev));
        bound = true;
      }
    } catch {
      bound = false;
    }
    if (!bound) {
      // 极端环境兜底：直接挂 wx 触摸回调（仅当 window 不可监听时）
      try {
        this.wx.onTouchStart((res: any) => record('start', { touches: res?.touches, changedTouches: res?.changedTouches ?? res?.touches }));
        this.wx.onTouchMove((res: any) => record('move', { touches: res?.touches, changedTouches: res?.changedTouches ?? res?.touches }));
        this.wx.onTouchEnd((res: any) => record('end', { touches: res?.touches, changedTouches: res?.changedTouches ?? res?.touches }));
        this.wx.onTouchCancel((res: any) => record('cancel', { touches: res?.touches, changedTouches: res?.changedTouches ?? res?.touches }));
      } catch {
        /* ignore */
      }
    }
  }

  // ==================== 渲染器 / 场景 ====================

  private captureRenderer(): void {
    if (!this.game) return;
    const g = this.game as unknown as Record<string, any>;
    const type = Number(g.renderer?.type ?? g.config?.renderType ?? -1);
    this.rendererType = type;
    if (type === Phaser.WEBGL) this.rendererName = 'WEBGL';
    else if (type === Phaser.CANVAS) this.rendererName = 'CANVAS';
    else if (type === (Phaser as unknown as { HEADLESS?: number }).HEADLESS) this.rendererName = 'HEADLESS';
    else this.rendererName = 'UNKNOWN';

    const canvas = g.canvas;
    this.canvasSize = {
      w: Number(canvas?.width ?? 0),
      h: Number(canvas?.height ?? 0),
      cssW: String(canvas?.style?.width ?? ''),
      cssH: String(canvas?.style?.height ?? ''),
    };
    this.phaserVersion = String((Phaser as unknown as { VERSION?: string }).VERSION ?? '');
  }

  private pollScenes(): void {
    const g = this.game as unknown as Record<string, any> | null;
    if (!g || !g.scene || typeof g.scene.getScenes !== 'function') return;
    let keys: string[] = [];
    try {
      const list = g.scene.getScenes(true);
      if (Array.isArray(list)) {
        keys = list
          .map((s: any) => String(s?.sys?.settings?.key ?? s?.scene?.key ?? ''))
          .filter((k: string) => !!k && k !== '__');
      }
    } catch {
      return;
    }
    const joined = keys.join('+') || '(none)';
    if (joined === this.currentScenes) return;

    const prev = this.currentScenes;
    this.currentScenes = joined;
    const t = this.elapsed();
    this.sceneHistory.push({ t, scenes: joined });
    if (this.sceneHistory.length > 200) this.sceneHistory.shift();

    const hasRealScene = keys.some((k) => k !== 'Boot');
    const firstReal = hasRealScene && this.timeline['first-scene'] === undefined;
    if (firstReal) this.mark('first-scene');

    const msg = `[diag] scene ${prev || '(none)'} -> ${joined} (+${Math.round(t)}ms)`;
    this.logLine(msg);
    this.realtime(msg);
  }

  // ==================== FPS 采样 ====================

  private startLoop(): void {
    const host = getHostGlobal();
    const raf: unknown = host.requestAnimationFrame;
    if (typeof raf !== 'function') return;
    const invoke = (cb: (ts: number) => void): number => {
      try {
        // 真机原生 rAF 可能依赖接收者，丢失 this 时会抛错；失败则退回定时器
        return (raf as (this: unknown, cb: (ts: number) => void) => number).call(host, cb);
      } catch {
        return setTimeout(() => cb(Date.now()), 16) as unknown as number;
      }
    };
    const tick = (ts: number): void => {
      this.rafId = invoke(tick);
      this.onFrame(ts);
    };
    this.rafId = invoke(tick);
  }

  private isHidden(): boolean {
    if (this.paused) return true;
    try {
      return typeof document !== 'undefined' && !!document.hidden;
    } catch {
      return false;
    }
  }

  private onFrame(tsRaw: number): void {
    const ts = typeof tsRaw === 'number' ? tsRaw : Date.now();
    this.frameCount++;
    if (this.frameCount % 10 === 0) this.pollScenes();

    if (this.isHidden()) {
      this.lastFrameTs = null;
      return;
    }

    if (this.lastFrameTs !== null) {
      const dt = ts - this.lastFrameTs;
      if (dt > 0 && dt < 2000) {
        if (dt > this.worstFrameMs) this.worstFrameMs = dt;
        if (dt > 50) this.jank50++;
        if (dt > 100) this.jank100++;

        this.secFrames++;
        if (this.secStart === 0) this.secStart = ts;
        const dur = ts - this.secStart;
        if (dur >= 1000) {
          const fps = Math.max(0, Math.round((this.secFrames * 1000) / dur));
          this.fpsSamples.push(fps);
          if (this.fpsSamples.length > 7200) this.fpsSamples.shift();
          this.secFrames = 0;
          this.secStart = ts;
          if (this.fpsSamples.length > 2 && ts - this.lastLogTs >= 5000) {
            this.lastLogTs = ts;
            this.logStatus();
          }
        }
      }
    }
    this.lastFrameTs = ts;
  }

  private fpsStats(): { current: number | null; avgRecent: number | null; min: number | null; max: number | null; samples: number } {
    const s = this.fpsSamples;
    if (!s.length) return { current: null, avgRecent: null, min: null, max: null, samples: 0 };
    const recent = s.slice(-10);
    // 前 2 个样本包含启动阶段，不计入最低值
    const warmed = s.length > 2 ? s.slice(2) : s;
    let sum = 0;
    for (const v of recent) sum += v;
    let min = warmed[0];
    let max = warmed[0];
    for (const v of warmed) {
      if (v < min) min = v;
      if (v > max) max = v;
    }
    return {
      current: s[s.length - 1],
      avgRecent: Math.round(sum / recent.length),
      min,
      max,
      samples: s.length,
    };
  }

  private logStatus(): void {
    const fps = this.fpsStats();
    const line =
      `[diag] t=${(this.elapsed() / 1000).toFixed(0)}s scene=${this.currentScenes || '?'} ` +
      `fps=${fps.current ?? '-'}/${fps.avgRecent ?? '-'}/${fps.min ?? '-'} worst=${this.worstFrameMs.toFixed(0)}ms ` +
      `jank50=${this.jank50} memWarn=${this.memoryWarnings.length} touch=${this.touches.start} ` +
      `save=${this.storage.saves}${this.storage.lastSaveBytes ? `(${this.storage.lastSaveBytes}B/${this.storage.maxSaveMs.toFixed(0)}ms)` : ''}`;
    this.logLine(line);
  }

  // ==================== 日志输出 ====================

  private logLine(text: string): void {
    try {
      console.log(text);
    } catch {
      /* ignore */
    }
  }

  private realtime(text: string): void {
    if (!this.wx) return;
    try {
      const mgr = typeof this.wx.getRealtimeLogManager === 'function' ? this.wx.getRealtimeLogManager() : null;
      if (mgr && typeof mgr.info === 'function') mgr.info(text);
    } catch {
      /* ignore */
    }
  }
}

/** 全局单例（业务侧与调试命令均通过它记录/读取） */
export const diagnostics = new GameDiagnostics();