/**
 * 小红书小工具容器适配层（离线 zip 版）。
 *
 * 只有两件事：
 *   1. **本地缓存**：容器内禁止 localStorage / IndexedDB / Cookie，键值数据统一走
 *      `window.xhs.miniTool.setStorage / getStorage`（客户端 9.46.0+）。这套接口是
 *      异步的，而存档 / 菜单偏好 / HUD 提示都是同步读，所以这里做成
 *      「开局一次异步灌进内存 → 之后同步读写内存 → 写操作异步落盘」。
 *   2. **屏幕常亮**：游戏进行时申请常亮（客户端 9.55+），离开对战撤销。
 *
 * 口径（对齐小工具在线文档 §3.6 / §3.7）：
 *   · 版本未知、SDK 缺失、方法缺失、调用失败 —— 都**不**回退到浏览器存储，
 *     当次会话用内存兜底，数据不持久化，仅在控制台留一行 warn。
 *   · 唯一的浏览器存储路径是「根本不在小工具容器里」（没有 window.xhs），
 *     那是 GitHub Pages 上的网页版，不属于小工具产物。
 */

type LaunchOptions = { miniToolEnv?: { buildVersion?: number | string } };

type MiniToolApi = {
  getLaunchOptions?: () => Promise<LaunchOptions>;
  getStorage?: (opts: { key: string; encrypt?: boolean }) => Promise<{ data?: string | null }>;
  setStorage?: (opts: { key: string; data: string; encrypt?: boolean }) => Promise<{ errMsg?: string }>;
  removeStorage?: (opts: { key: string }) => Promise<unknown>;
  setKeepScreenOn?: (opts: { keepScreenOn: boolean }) => Promise<unknown>;
};

type XhsNs = { launchOptions?: LaunchOptions; miniTool?: MiniToolApi };

/** Storage 最低客户端版本（9.46.0） */
export const STORAGE_MIN_CLIENT_VERSION = 9460;
/** 屏幕常亮最低客户端版本（9.55） */
export const KEEP_SCREEN_ON_MIN_CLIENT_VERSION = 9550;

const SAVE_KEY = 'lao_lei_save_v1';
const MENU_KEY = 'lao_lei_menu_scene_v2';
const HUD_HINT_KEY = 'lao_lei_hud_panel_hint_v1';

/** 开局需要预热的 key（容器存储是异步读，必须在建场景前灌进内存） */
export const STORAGE_KEYS = [SAVE_KEY, MENU_KEY, HUD_HINT_KEY] as const;

function xhs(): XhsNs | undefined {
  return (window as unknown as { xhs?: XhsNs }).xhs;
}

function miniTool(): MiniToolApi | undefined {
  const ns = xhs();
  return ns && ns.miniTool;
}

/** 同步读 buildVersion：末 3 位是编译序号，判断版本时要 /1000 取整 */
function readBuildVersion(launchOptions: LaunchOptions | undefined): number | null {
  const value = launchOptions && launchOptions.miniToolEnv && launchOptions.miniToolEnv.buildVersion;
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (!/^[1-9]\d{6,}$/.test(String(value))) return null;
  const version = Number(value);
  return Number.isSafeInteger(version) ? version : null;
}

/** 客户端版本号（9462004 → 9462，即 9.46.2）；取不到返回 null */
export async function getClientVersion(): Promise<number | null> {
  const ns = xhs();
  const sync = readBuildVersion(ns && ns.launchOptions);
  if (sync !== null) return Math.floor(sync / 1000);
  const api = miniTool();
  if (!api || typeof api.getLaunchOptions !== 'function') return null;
  const launchOptions = await withTimeout(api.getLaunchOptions(), 600, 'getLaunchOptions');
  const value = readBuildVersion(launchOptions || undefined);
  return value === null ? null : Math.floor(value / 1000);
}

/** 容器 SDK 可能晚于页面脚本注入：最多等这么久再判定「没有」 */
async function waitForMiniTool(ms: number): Promise<MiniToolApi | undefined> {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    const api = miniTool();
    if (api) return api;
    await new Promise((r) => setTimeout(r, 50));
  }
  return miniTool();
}

declare const __WEB_STORAGE_FALLBACK__: boolean | undefined;

/**
 * 站外网页（GitHub Pages / 本地 dev）才允许走 localStorage。
 * 小工具打包时由 `vite.config.xhs.ts` 把 `__WEB_STORAGE_FALLBACK__` 定义成 false，
 * 这段分支连同 localStorage 调用会在压缩阶段被整块消除 —— 容器产物里不留一行。
 */
const WEB_FALLBACK: boolean = typeof __WEB_STORAGE_FALLBACK__ === 'boolean'
  ? __WEB_STORAGE_FALLBACK__
  : true;

/**
 * 给任何 Promise 套一层「最多等这么久」。
 *
 * 容器里踩过的坑：`getStorage` / `getLaunchOptions` 在某些客户端 / 模拟器上
 * 既不 resolve 也不 reject，`await` 就永远停在那里 —— 表现是首屏 splash 一直转，
 * 游戏根本没开始（真机上只看到「正在准备战场…」）。
 * 所有预热都必须有上限，超时按「读不到」处理，绝不阻塞开局。
 */
function withTimeout<T>(p: Promise<T>, ms: number, label: string): Promise<T | null> {
  return new Promise<T | null>((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      console.warn(`[miniTool] ${label} 超时（${ms}ms），按不可用处理`);
      resolve(null);
    }, ms);
    p.then((v) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(v);
    }, (e) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      console.warn(`[miniTool] ${label} 失败`, e);
      resolve(null);
    });
  });
}

type StoreMode = 'web' | 'container' | 'memory';

const memory = new Map<string, string>();
let storeMode: StoreMode = 'memory';
let ready = false;

/**
 * 开局预热：把已知 key 从容器存储读进内存。
 *
 * 必须在 `new Phaser.Game()` 之前 await，之后所有 `getItem` 都是同步的。
 * 单次 getStorage 失败只影响该 key（按「没有存档」处理并 warn），不阻断启动。
 */
export async function initMiniToolStorage(): Promise<void> {
  if (ready) return;
  ready = true;

  if (!xhs()) {
    // 不在容器内（网页版调试 / GitHub Pages）：沿用浏览器存储；小工具包里这段已被消除
    if (WEB_FALLBACK) storeMode = 'web';
    return;
  }

  const api = await waitForMiniTool(800);
  const version = await getClientVersion();
  if (version === null) {
    storeMode = 'memory';
    console.warn('[miniTool] 客户端版本未知，容器存储不可用：本次会话不持久化');
    return;
  }
  if (version < STORAGE_MIN_CLIENT_VERSION) {
    storeMode = 'memory';
    console.warn('[miniTool] 客户端过低（需 9.46.0+），容器存储不可用：本次会话不持久化');
    return;
  }
  if (!api || typeof api.getStorage !== 'function' || typeof api.setStorage !== 'function') {
    storeMode = 'memory';
    console.warn('[miniTool] 存储 SDK 或方法缺失：本次会话不持久化');
    return;
  }

  storeMode = 'container';
  for (const key of STORAGE_KEYS) {
    let res: { data?: string | null } | null = null;
    try {
      res = await withTimeout(api.getStorage({ key }), 600, `getStorage(${key})`);
    } catch (e) {
      // 同步抛错（参数 / 权限）也只影响这一个 key
      console.warn(`[miniTool] 读取 ${key} 失败，按无存档处理`, e);
    }
    const data = res && res.data;
    // iOS 在 key 不存在时仍 resolve，data 为 "" 或 null，按无缓存处理
    if (typeof data === 'string' && data !== '') memory.set(key, data);
  }
}

/** 同步读缓存；容器内未持久化时返回 null */
export function getItem(key: string): string | null {
  if (WEB_FALLBACK && storeMode === 'web') {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }
  const value = memory.get(key);
  return value === undefined ? null : value;
}

/** 同步写内存 + 异步落盘；返回是否「已进入持久化队列」 */
export function setItem(key: string, value: string): void {
  if (WEB_FALLBACK && storeMode === 'web') {
    try {
      localStorage.setItem(key, value);
    } catch {
      // 隐私模式 / 配额满：本次有效，不持久化
    }
    return;
  }
  memory.set(key, value);
  if (storeMode !== 'container') return;
  const api = miniTool();
  if (!api || typeof api.setStorage !== 'function') return;
  api.setStorage({ key, data: value }).catch((e) => {
    console.warn(`[miniTool] 写入 ${key} 失败`, e);
  });
}

/** 删除缓存；容器内同样落盘 */
export function removeItem(key: string): void {
  if (WEB_FALLBACK && storeMode === 'web') {
    try {
      localStorage.removeItem(key);
    } catch {
      // 忽略
    }
    return;
  }
  memory.delete(key);
  if (storeMode !== 'container') return;
  const api = miniTool();
  if (!api || typeof api.removeStorage !== 'function') return;
  api.removeStorage({ key }).catch((e) => {
    console.warn(`[miniTool] 删除 ${key} 失败`, e);
  });
}

/** 当前是否运行在小工具容器内（供 UI 做「存档不可用」提示时判断） */
export function isInContainer(): boolean {
  return !!xhs();
}

/** 存储是否可持久化（容器内客户端不达标时为 false） */
export function isStoragePersistent(): boolean {
  return storeMode === 'container' || (WEB_FALLBACK && storeMode === 'web');
}

let keepScreenOnState: boolean | null = null;

/**
 * 申请 / 撤销屏幕常亮（客户端 9.55+）。
 * 失败只打日志，不阻塞游戏；PC 模拟器只返回成功，不实际生效。
 */
export function setKeepScreenOn(on: boolean): void {
  if (keepScreenOnState === on) return;
  const api = miniTool();
  if (!api || typeof api.setKeepScreenOn !== 'function') return;
  keepScreenOnState = on;
  void (async () => {
    const version = await getClientVersion();
    if (version === null || version < KEEP_SCREEN_ON_MIN_CLIENT_VERSION) {
      keepScreenOnState = null;
      return;
    }
    try {
      await api.setKeepScreenOn!({ keepScreenOn: on });
    } catch (e) {
      keepScreenOnState = null;
      console.warn('[miniTool] setKeepScreenOn 失败', e);
    }
  })();
}
