/**
 * 老雷幸存者 · 微信小游戏薄适配层（阶段一：最小可运行验证）
 *
 * 由 scripts/build-minigame.mjs 内联到 minigame/game.js 的最顶部，先于业务 bundle 执行。
 * 只补齐 Phaser 3.90 与业务代码在小游戏环境里实际会碰到的 BOM / DOM 面：
 *   - 上屏主画布（wx.createCanvas() 首次调用）与 DOM 属性补丁（style / getBoundingClientRect / addEventListener）
 *   - window / document / navigator / Image / HTMLCanvasElement / localStorage
 *   - 触摸事件转发（wx.onTouchStart/Move/End/Cancel → canvas + window 监听器，target 为 canvas）
 *   - 窗口变化（wx.onWindowResize）与前后台（wx.onHide/onShow → visibilitychange）
 *
 * 重要：微信开发者工具 / PC 版微信环境里，全局 `window`、`document` 可能是**已存在且不可重新赋值**的原生桩对象
 * （官方 weapp-adapter 也为此分了 platform === 'devtools' 分支）。因此这里不直接 `global.document = ...`，
 * 而是：已存在就逐属性补丁（defineProperty，仅当属性缺失或可配置），不存在才整体挂上。
 *
 * 官方 weapp-adapter 只是参考实现，这里按本项目实测依赖裁到最小；正式适配层在此基础上演进。
 * 注意：本文件不使用严格模式、不使用 ?. / ?? 等新语法，避免旧 iOS JSC 与赋值失败抛错。
 */
(function () {
  var G = (typeof GameGlobal !== 'undefined' && GameGlobal)
    ? GameGlobal
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  if (G.__wxAdapterInstalled) return;
  G.__wxAdapterInstalled = true;
  // 供业务侧 Diagnostics 计算启动时间线（adapter → bundle → ready → first-render → first-scene）
  G.__wxAdapterStart = Date.now();

  // ==================== 基础环境信息 ====================

  function readWindowInfo() {
    try {
      return wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync();
    } catch (e) {
      return {};
    }
  }

  function readDeviceInfo() {
    try {
      if (wx.getDeviceInfo) return wx.getDeviceInfo();
      return wx.getSystemInfoSync();
    } catch (e) {
      return {};
    }
  }

  var winInfo = readWindowInfo();
  var devInfo = readDeviceInfo();

  var winW = winInfo.windowWidth || winInfo.screenWidth || 375;
  var winH = winInfo.windowHeight || winInfo.screenHeight || 667;
  var dpr = winInfo.pixelRatio || 1;

  // 开发者工具等环境里 window 已存在；真机小游戏没有 window
  var hasNativeWindow = false;
  try { hasNativeWindow = (typeof window !== 'undefined') && typeof window === 'object' && window !== null; } catch (e) {}
  var W = hasNativeWindow ? window : G;

  // ==================== 跨环境安全赋值 ====================

  function describe(obj, key) {
    try { return Object.getOwnPropertyDescriptor(obj, key); } catch (e) { return null; }
  }

  /** 属性缺失或可配置 → defineProperty 覆盖；只读不可配置 → 保留原值。返回是否得到期望值。 */
  function defineSafe(obj, key, value) {
    if (!obj) return false;
    var d = describe(obj, key);
    if (!d || d.configurable) {
      try {
        Object.defineProperty(obj, key, { value: value, writable: true, configurable: true, enumerable: true });
        return true;
      } catch (e) {
        // 落到直接赋值
      }
    } else if ('value' in d && d.writable === false && d.configurable === false) {
      return false;
    }
    try { if (obj[key] !== value) obj[key] = value; } catch (e) {}
    try { return obj[key] === value; } catch (e) { return false; }
  }

  function defineGetterSafe(obj, key, get) {
    if (!obj) return false;
    var d = describe(obj, key);
    if (!d || d.configurable) {
      try {
        Object.defineProperty(obj, key, { get: get, configurable: true, enumerable: true });
        return true;
      } catch (e) {}
    }
    return false;
  }

  function defineGlobal(key, value) {
    var ok = defineSafe(G, key, value);
    if (W !== G) defineSafe(W, key, value);
    return ok;
  }

  function defineGlobalGetter(key, get) {
    var ok = defineGetterSafe(G, key, get);
    if (W !== G) defineGetterSafe(W, key, get);
    return ok;
  }

  function existsOn(obj, key) {
    try { return typeof obj[key] !== 'undefined'; } catch (e) { return false; }
  }

  function existsAnywhere(key) {
    if (existsOn(G, key)) return true;
    if (W !== G && existsOn(W, key)) return true;
    return false;
  }

  /**
   * 保证 GameGlobal 与已有 window 两端都有同一个实现（缺哪边补哪边）。
   * 开发者工具里 Phaser 读的是 window.performance.now()，若只在 GameGlobal 有、window 没有就会炸。
   */
  function ensureBoth(key, factory) {
    var existing;
    try {
      existing = (typeof G[key] !== 'undefined') ? G[key] : (W !== G ? W[key] : undefined);
    } catch (e) {
      existing = undefined;
    }
    var value = (existing !== undefined && existing !== null) ? existing : factory();
    defineSafe(G, key, value);
    if (W !== G) defineSafe(W, key, value);
    return value;
  }

  // ==================== 事件派发器 ====================

  function makeEmitter() {
    var map = Object.create(null);
    return {
      add: function (type, fn) {
        if (typeof fn !== 'function') return;
        (map[type] || (map[type] = [])).push(fn);
      },
      remove: function (type, fn) {
        var list = map[type];
        if (!list) return;
        var i = list.indexOf(fn);
        if (i >= 0) list.splice(i, 1);
      },
      emit: function (type, event) {
        var list = map[type];
        if (!list) return;
        // 复制一份再遍历：监听器里可能反注册
        var snapshot = list.slice();
        for (var i = 0; i < snapshot.length; i++) {
          try {
            snapshot[i].call(this, event);
          } catch (e) {
            console.error('[adapter] ' + type + ' listener error:', e);
          }
        }
      }
    };
  }

  var windowEvents = makeEmitter();
  var canvasEvents = makeEmitter();
  var documentEvents = makeEmitter();

  // ==================== 上屏主画布 ====================

  // 首次 wx.createCanvas() 才是显示在屏幕上的主画布；之后调用都是离屏画布。
  var mainCanvas = wx.createCanvas();
  G.__wxMainCanvas = mainCanvas;

  function rect() {
    return { left: 0, top: 0, right: winW, bottom: winH, width: winW, height: winH, x: 0, y: 0 };
  }

  try {
    if (!mainCanvas.style) mainCanvas.style = {};
    mainCanvas.getBoundingClientRect = rect;
    mainCanvas.addEventListener = function (type, fn) { canvasEvents.add(type, fn); };
    mainCanvas.removeEventListener = function (type, fn) { canvasEvents.remove(type, fn); };
    mainCanvas.dispatchEvent = function (ev) { if (ev && ev.type) canvasEvents.emit(ev.type, ev); };
    mainCanvas.focus = mainCanvas.focus || function () {};
  } catch (e) {
    console.warn('[adapter] 主画布补丁失败:', e);
  }

  // 小游戏 WebGL 上下文若缺浏览器侧常用成员，这里补上最小实现（不改变已有成员）
  var rawGetContext = mainCanvas.getContext ? mainCanvas.getContext.bind(mainCanvas) : null;
  if (rawGetContext) {
    mainCanvas.getContext = function (type, attrs) {
      var ctx = rawGetContext(type, attrs);
      if (ctx && /webgl/i.test(String(type))) {
        try { if (typeof ctx.isContextLost !== 'function') ctx.isContextLost = function () { return false; }; } catch (e) {}
        try { if (!ctx.canvas) ctx.canvas = mainCanvas; } catch (e) {}
      }
      return ctx;
    };
  }

  // ==================== window ====================

  if (W === G) {
    defineSafe(G, 'window', G);
  } else {
    defineSafe(W, 'window', W);
    defineSafe(W, 'self', W);
    defineSafe(W, 'top', W);
    defineSafe(W, 'parent', W);
  }
  defineGlobal('self', W);
  defineGlobal('top', W);
  defineGlobal('parent', W);

  defineGlobalGetter('innerWidth', function () { return winW; });
  defineGlobalGetter('innerHeight', function () { return winH; });
  defineGlobalGetter('outerWidth', function () { return winW; });
  defineGlobalGetter('outerHeight', function () { return winH; });
  defineGlobalGetter('devicePixelRatio', function () { return dpr; });
  // 若上面的 getter 因原生只读属性没装上，至少尝试静态赋值一次
  if (!existsAnywhere('devicePixelRatio')) defineGlobal('devicePixelRatio', dpr);

  defineGlobal('pageXOffset', 0);
  defineGlobal('pageYOffset', 0);
  defineGlobal('scrollX', 0);
  defineGlobal('scrollY', 0);
  defineGlobal('screen', { width: winInfo.screenWidth || winW, height: winInfo.screenHeight || winH, availWidth: winW, availHeight: winH });

  defineGlobal('addEventListener', function (type, fn) { windowEvents.add(type, fn); });
  defineGlobal('removeEventListener', function (type, fn) { windowEvents.remove(type, fn); });
  defineGlobal('dispatchEvent', function (ev) { if (ev && ev.type) windowEvents.emit(ev.type, ev); });
  ensureBoth('focus', function () { return function () {}; });
  ensureBoth('blur', function () { return function () {}; });

  ensureBoth('requestAnimationFrame', function () {
    return function (cb) {
      return setTimeout(function () { cb(Date.now()); }, 16);
    };
  });
  ensureBoth('cancelAnimationFrame', function () {
    return function (id) { clearTimeout(id); };
  });

  ensureBoth('matchMedia', function () {
    return function (query) {
      var q = String(query || '');
      var landscape = winW >= winH;
      var matches = (/landscape/.test(q) && landscape) || (/portrait/.test(q) && !landscape);
      return {
        media: q, matches: matches, onchange: null,
        addListener: function () {}, removeListener: function () {},
        addEventListener: function () {}, removeEventListener: function () {}, dispatchEvent: function () { return false; }
      };
    };
  });

  ensureBoth('location', function () {
    return {
      href: 'https://game.local/', protocol: 'https:', host: 'game.local', hostname: 'game.local',
      port: '', pathname: '/', search: '', hash: '', origin: 'https://game.local'
    };
  });
  ensureBoth('performance', function () {
    return { now: function () { return Date.now(); } };
  });
  // Vite 产物顶部的 modulepreload polyfill 会用到（实际已在 relList.supports 处短路）
  ensureBoth('MutationObserver', function () {
    return function MutationObserver() {
      this.observe = function () {};
      this.disconnect = function () {};
      this.takeRecords = function () { return []; };
    };
  });

  // ==================== navigator ====================

  var platform = String(devInfo.platform || 'devtools').toLowerCase();
  var system = String(devInfo.system || '');
  var ua;
  if (platform === 'ios') {
    var iosVer = system.replace(/[^0-9_.]/g, '').replace(/\./g, '_') || '16_0';
    ua = 'Mozilla/5.0 (iPhone; CPU iPhone OS ' + iosVer + ' like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 MicroMessenger/8.0.0 NetType/WIFI Language/zh_CN miniProgram';
  } else if (platform === 'android') {
    ua = 'Mozilla/5.0 (Linux; Android 13; ' + (devInfo.model || 'Android') + ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Mobile Safari/537.36 MicroMessenger/8.0.0 NetType/WIFI Language/zh_CN miniProgram';
  } else {
    ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 MicroMessenger/8.0.0 miniProgram';
  }
  var navValues = {
    userAgent: ua,
    platform: platform,
    maxTouchPoints: 1, // VirtualJoystick.checkTouchDevice() 依赖它判定触屏
    language: 'zh-CN',
    languages: ['zh-CN', 'en'],
    appName: 'Netscape',
    appVersion: ua,
    onLine: true,
    hardwareConcurrency: 4,
    vendor: ''
  };
  var existingNav = null;
  try { existingNav = (typeof navigator !== 'undefined' && navigator) ? navigator : null; } catch (e) {}
  var nav = (existingNav && typeof existingNav === 'object') ? existingNav : {};
  for (var nk in navValues) {
    if (Object.prototype.hasOwnProperty.call(navValues, nk)) defineSafe(nav, nk, navValues[nk]);
  }
  defineGlobal('navigator', nav);

  // ==================== document ====================

  function makeStubElement(tag) {
    var name = String(tag || 'div').toUpperCase();
    var el = {
      tagName: name,
      nodeName: name,
      nodeType: 1,
      style: { cssText: '', setProperty: function () {}, removeProperty: function () {} },
      dataset: {},
      attributes: {},
      children: [],
      childNodes: [],
      classList: { add: function () {}, remove: function () {}, toggle: function () {}, contains: function () { return false; } },
      // Vite modulepreload polyfill：supports('modulepreload') 为真时直接 return，不再走 MutationObserver
      relList: { supports: function () { return true; } },
      ontouchstart: null,
      ontouchmove: null,
      ontouchend: null,
      setAttribute: function (k, v) { el[k] = v; },
      getAttribute: function (k) { return el[k] === undefined ? null : el[k]; },
      removeAttribute: function (k) { try { delete el[k]; } catch (e) {} },
      appendChild: function (c) { return c; },
      removeChild: function (c) { return c; },
      insertBefore: function (c) { return c; },
      contains: function () { return false; },
      addEventListener: function () {},
      removeEventListener: function () {},
      getBoundingClientRect: rect,
      focus: function () {},
      blur: function () {},
      click: function () {},
      remove: function () {},
      offsetWidth: winW,
      offsetHeight: winH,
      clientWidth: winW,
      clientHeight: winH
    };
    return el;
  }

  var docEl = makeStubElement('html');
  var bodyEl = makeStubElement('body');

  var doc = {
    readyState: 'complete', // Phaser 的 DOMContentLoaded 看到 complete 会立刻回调，不再等事件
    hidden: false,
    visibilityState: 'visible',
    title: '',
    ontouchstart: null,
    ontouchmove: null,
    ontouchend: null,
    createElement: function (tag) {
      tag = String(tag || '').toLowerCase();
      if (tag === 'canvas') return wx.createCanvas(); // 首次已被主画布占用，这里拿到的都是离屏画布
      if (tag === 'img' || tag === 'image') return wx.createImage ? wx.createImage() : makeStubElement(tag);
      return makeStubElement(tag);
    },
    createElementNS: function (ns, tag) { return doc.createElement(tag); },
    createTextNode: function (text) { return { nodeType: 3, textContent: String(text) }; },
    getElementById: function () { return makeStubElement('div'); },
    getElementsByTagName: function () { return []; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    // Phaser 3.90 InputManager.onTouchMove 会调用它判断指针是否在画布上；主画布铺满窗口，恒返回主画布
    elementFromPoint: function (x, y) { return mainCanvas; },
    addEventListener: function (type, fn) { documentEvents.add(type, fn); },
    removeEventListener: function (type, fn) { documentEvents.remove(type, fn); },
    hasFocus: function () { return true; }
  };
  doc.documentElement = docEl;
  doc.head = docEl;
  doc.body = bodyEl;

  /** 把我们的 document 实现逐属性补到目标对象上（原生已有且可配置的会覆盖；只读不可配置的保留原值）。 */
  function absorbDocument(target) {
    for (var k in doc) {
      if (Object.prototype.hasOwnProperty.call(doc, k)) defineSafe(target, k, doc[k]);
    }
    return target;
  }

  var existingDocG = null;
  var existingDocW = null;
  try { existingDocG = G.document; } catch (e) {}
  try { if (W !== G) existingDocW = W.document; } catch (e) {}

  var finalDoc = doc;
  if (existingDocG && typeof existingDocG === 'object') finalDoc = absorbDocument(existingDocG);
  defineGlobal('document', finalDoc); // devtools 下可能无法重新赋值 —— 上面已就地补丁，bare document 仍是同一个原生对象
  if (W !== G) {
    if (existingDocW && typeof existingDocW === 'object' && existingDocW !== finalDoc) absorbDocument(existingDocW);
  }

  // 诊断：这两个属性是 Phaser 启动期的硬依赖，缺任何一个后面都会报看不懂的错
  if (!finalDoc.documentElement) {
    console.error('[adapter] document.documentElement 补丁失败（原生 document 上该属性为只读且不存在）');
  }
  if (finalDoc.createElement !== doc.createElement) {
    console.warn('[adapter] document.createElement 未能接管（原生只读），canvas 将不会走 wx.createCanvas');
  }

  // Phaser 运行期会做 `instanceof HTMLCanvasElement`（CanvasPool.remove / TextureManager），优先用带 hasInstance 的构造器
  function ensureCtor(key, ctor, onlyIfMissing) {
    var existing;
    try { existing = (typeof G[key] !== 'undefined') ? G[key] : (W !== G ? W[key] : undefined); } catch (e) {}
    if (onlyIfMissing && typeof existing === 'function') return;
    defineGlobal(key, ctor);
  }

  ensureCtor('HTMLCanvasElement', (function () {
    var C = function HTMLCanvasElement() {};
    try {
      Object.defineProperty(C, Symbol.hasInstance, {
        value: function (obj) { return !!obj && typeof obj.getContext === 'function'; }
      });
    } catch (e) {}
    return C;
  })(), false);

  ensureCtor('HTMLElement', function HTMLElement() {}, false);
  ensureCtor('HTMLImageElement', function HTMLImageElement() {}, false);

  // Phaser 启动时用 new Image() 加载 __DEFAULT / __MISSING / __WHITE 三张内置 dataURL 图；
  // 统一走 wx.createImage()，避免 devtools 原生 DOM Image 与 wx WebGL 上下文混用
  ensureCtor('Image', function Image() {
    return wx.createImage ? wx.createImage() : makeStubElement('img');
  }, false);

  // ==================== localStorage → wx storage ====================

  var lsValues = {
    getItem: function (key) {
      try {
        var v = wx.getStorageSync(String(key));
        if (v === '' || v === undefined || v === null) return null;
        return typeof v === 'string' ? v : JSON.stringify(v);
      } catch (e) {
        return null;
      }
    },
    setItem: function (key, value) {
      try {
        wx.setStorageSync(String(key), String(value));
      } catch (e) {
        console.warn('[adapter] localStorage.setItem 失败:', key, e);
      }
    },
    removeItem: function (key) {
      try { wx.removeStorageSync(String(key)); } catch (e) {}
    },
    clear: function () {
      try { wx.clearStorageSync(); } catch (e) {}
    },
    key: function () { return null; }
  };
  var existingLs = null;
  try { existingLs = (typeof localStorage !== 'undefined' && localStorage) ? localStorage : null; } catch (e) {}
  var ls = (existingLs && typeof existingLs === 'object') ? existingLs : {};
  for (var lk in lsValues) {
    if (Object.prototype.hasOwnProperty.call(lsValues, lk)) defineSafe(ls, lk, lsValues[lk]);
  }
  defineGlobal('localStorage', ls);

  // ==================== 窗口尺寸变化 ====================

  function syncViewportSize() {
    var info = readWindowInfo();
    winW = info.windowWidth || winW;
    winH = info.windowHeight || winH;
    dpr = info.pixelRatio || dpr;
    docEl.offsetWidth = docEl.clientWidth = bodyEl.offsetWidth = bodyEl.clientWidth = winW;
    docEl.offsetHeight = docEl.clientHeight = bodyEl.offsetHeight = bodyEl.clientHeight = winH;
  }

  if (typeof wx.onWindowResize === 'function') {
    wx.onWindowResize(function (res) {
      if (res && res.size) {
        winW = res.size.windowWidth || winW;
        winH = res.size.windowHeight || winH;
      }
      syncViewportSize();
      windowEvents.emit('resize', { type: 'resize', target: W });
      windowEvents.emit('orientationchange', { type: 'orientationchange', target: W });
    });
  }

  // ==================== 触摸事件转发 ====================

  function normalizeTouch(t, target) {
    var pageX = t.pageX !== undefined ? t.pageX : (t.clientX !== undefined ? t.clientX : 0);
    var pageY = t.pageY !== undefined ? t.pageY : (t.clientY !== undefined ? t.clientY : 0);
    return {
      identifier: t.identifier,
      pageX: pageX,
      pageY: pageY,
      clientX: t.clientX !== undefined ? t.clientX : pageX,
      clientY: t.clientY !== undefined ? t.clientY : pageY,
      screenX: pageX,
      screenY: pageY,
      target: target,
      force: 1
    };
  }

  function emitTouch(type, res) {
    var target = mainCanvas;
    var touches = [];
    var changed = [];
    var i;
    var srcTouches = (res && res.touches) || [];
    var srcChanged = (res && res.changedTouches) || [];
    for (i = 0; i < srcTouches.length; i++) touches.push(normalizeTouch(srcTouches[i], target));
    for (i = 0; i < srcChanged.length; i++) changed.push(normalizeTouch(srcChanged[i], target));
    var ev = {
      type: type,
      touches: touches,
      targetTouches: touches,
      changedTouches: changed,
      target: target,
      currentTarget: target,
      timeStamp: Date.now(),
      cancelable: true,
      bubbles: true,
      defaultPrevented: false,
      preventDefault: function () { this.defaultPrevented = true; },
      stopPropagation: function () {},
      stopImmediatePropagation: function () {}
    };
    // 模拟 DOM 冒泡：canvas 监听器先收到，再冒泡到 window（window 侧监听器会因 target === canvas 自动跳过，不会重复处理）
    canvasEvents.emit(type, ev);
    windowEvents.emit(type, ev);
  }

  if (typeof wx.onTouchStart === 'function') {
    wx.onTouchStart(function (res) { emitTouch('touchstart', res); });
    wx.onTouchMove(function (res) { emitTouch('touchmove', res); });
    wx.onTouchEnd(function (res) { emitTouch('touchend', res); });
    wx.onTouchCancel(function (res) { emitTouch('touchcancel', res); });
  }

  // ==================== 前后台（生命周期） ====================

  function setHidden(hidden) {
    defineSafe(finalDoc, 'hidden', hidden);
    defineSafe(finalDoc, 'visibilityState', hidden ? 'hidden' : 'visible');
    documentEvents.emit('visibilitychange', { type: 'visibilitychange', target: finalDoc });
  }

  if (typeof wx.onHide === 'function') {
    wx.onHide(function () {
      setHidden(true);
      windowEvents.emit('blur', { type: 'blur', target: W });
    });
  }
  if (typeof wx.onShow === 'function') {
    wx.onShow(function () {
      syncViewportSize();
      setHidden(false);
      windowEvents.emit('focus', { type: 'focus', target: W });
    });
  }
})();