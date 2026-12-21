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
 * 官方 weapp-adapter 只是参考实现，这里按本项目实测依赖裁到最小；正式适配层在此基础上演进。
 * 注意：本文件不使用严格模式、不使用 ?. / ?? 等新语法，避免旧 iOS JSC 与赋值失败抛错。
 */
(function () {
  var g = typeof GameGlobal !== 'undefined'
    ? GameGlobal
    : (typeof globalThis !== 'undefined' ? globalThis : this);

  if (g.__wxAdapterInstalled) return;
  g.__wxAdapterInstalled = true;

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
  g.__wxMainCanvas = mainCanvas;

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

  g.window = g;
  g.self = g;
  g.top = g;
  g.parent = g;

  function defineGetter(name, getter) {
    try {
      Object.defineProperty(g, name, { get: getter, configurable: true, enumerable: true });
    } catch (e) {
      g[name] = getter();
    }
  }
  defineGetter('innerWidth', function () { return winW; });
  defineGetter('innerHeight', function () { return winH; });
  defineGetter('outerWidth', function () { return winW; });
  defineGetter('outerHeight', function () { return winH; });
  defineGetter('devicePixelRatio', function () { return dpr; });

  g.pageXOffset = 0;
  g.pageYOffset = 0;
  g.scrollX = 0;
  g.scrollY = 0;
  g.screen = { width: winInfo.screenWidth || winW, height: winInfo.screenHeight || winH, availWidth: winW, availHeight: winH };

  g.addEventListener = function (type, fn) { windowEvents.add(type, fn); };
  g.removeEventListener = function (type, fn) { windowEvents.remove(type, fn); };
  g.dispatchEvent = function (ev) { if (ev && ev.type) windowEvents.emit(ev.type, ev); };
  g.focus = g.focus || function () {};
  g.blur = g.blur || function () {};

  if (typeof g.requestAnimationFrame !== 'function') {
    g.requestAnimationFrame = function (cb) {
      return setTimeout(function () { cb(Date.now()); }, 16);
    };
  }
  if (typeof g.cancelAnimationFrame !== 'function') {
    g.cancelAnimationFrame = function (id) { clearTimeout(id); };
  }

  g.matchMedia = g.matchMedia || function (query) {
    var q = String(query || '');
    var landscape = winW >= winH;
    var matches = (/landscape/.test(q) && landscape) || (/portrait/.test(q) && !landscape);
    return {
      media: q, matches: matches, onchange: null,
      addListener: function () {}, removeListener: function () {},
      addEventListener: function () {}, removeEventListener: function () {}, dispatchEvent: function () { return false; }
    };
  };

  g.location = g.location || {
    href: 'https://game.local/', protocol: 'https:', host: 'game.local', hostname: 'game.local',
    port: '', pathname: '/', search: '', hash: '', origin: 'https://game.local'
  };

  if (typeof g.performance === 'undefined') {
    g.performance = { now: function () { return Date.now(); } };
  }

  // Vite 产物顶部的 modulepreload polyfill 会用到（实际已在 relList.supports 处短路）
  if (typeof g.MutationObserver === 'undefined') {
    g.MutationObserver = function MutationObserver() {
      this.observe = function () {};
      this.disconnect = function () {};
      this.takeRecords = function () { return []; };
    };
  }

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
  var nav = {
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
  try {
    g.navigator = nav;
  } catch (e) {
    for (var nk in nav) { try { g.navigator[nk] = nav[nk]; } catch (e2) {} }
  }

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

  var document = {
    readyState: 'complete', // Phaser 的 DOMContentLoaded 看到 complete 会立刻回调，不再等事件
    hidden: false,
    visibilityState: 'visible',
    title: '',
    createElement: function (tag) {
      tag = String(tag || '').toLowerCase();
      if (tag === 'canvas') return wx.createCanvas(); // 首次已被主画布占用，这里拿到的都是离屏画布
      if (tag === 'img' || tag === 'image') return wx.createImage ? wx.createImage() : makeStubElement(tag);
      return makeStubElement(tag);
    },
    createElementNS: function (ns, tag) { return document.createElement(tag); },
    createTextNode: function (text) { return { nodeType: 3, textContent: String(text) }; },
    getElementById: function () { return makeStubElement('div'); },
    getElementsByTagName: function () { return []; },
    querySelector: function () { return null; },
    querySelectorAll: function () { return []; },
    addEventListener: function (type, fn) { documentEvents.add(type, fn); },
    removeEventListener: function (type, fn) { documentEvents.remove(type, fn); },
    hasFocus: function () { return true; }
  };
  document.documentElement = docEl;
  document.head = docEl;
  document.body = bodyEl;

  g.document = document;

  // Phaser 运行期会做 `instanceof HTMLCanvasElement`（CanvasPool.remove / TextureManager），必须给出构造器
  if (typeof g.HTMLCanvasElement === 'undefined') {
    g.HTMLCanvasElement = function HTMLCanvasElement() {};
    try {
      Object.defineProperty(g.HTMLCanvasElement, Symbol.hasInstance, {
        value: function (obj) { return !!obj && typeof obj.getContext === 'function'; }
      });
    } catch (e) {}
  }
  if (typeof g.HTMLElement === 'undefined') {
    g.HTMLElement = function HTMLElement() {};
  }
  if (typeof g.HTMLImageElement === 'undefined') {
    g.HTMLImageElement = function HTMLImageElement() {};
  }

  // Phaser 启动时用 new Image() 加载 __DEFAULT / __MISSING / __WHITE 三张内置 dataURL 图
  if (typeof g.Image === 'undefined') {
    g.Image = function Image() {
      return wx.createImage ? wx.createImage() : makeStubElement('img');
    };
  }

  // ==================== localStorage → wx storage ====================

  g.localStorage = {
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
      windowEvents.emit('resize', { type: 'resize', target: g });
      windowEvents.emit('orientationchange', { type: 'orientationchange', target: g });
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
    document.hidden = hidden;
    document.visibilityState = hidden ? 'hidden' : 'visible';
    documentEvents.emit('visibilitychange', { type: 'visibilitychange', target: document });
  }

  if (typeof wx.onHide === 'function') {
    wx.onHide(function () {
      setHidden(true);
      windowEvents.emit('blur', { type: 'blur', target: g });
    });
  }
  if (typeof wx.onShow === 'function') {
    wx.onShow(function () {
      syncViewportSize();
      setHidden(false);
      windowEvents.emit('focus', { type: 'focus', target: g });
    });
  }
})();