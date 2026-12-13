/**
 * 战斗诊断日志：神使 + 神之手（临时排查用，默认关闭）。
 *
 * 神之手（`godhand-*`）是 2026-12-12 追加的：神使那套「幽灵消失」的排查留下的基建，
 * 顺手把这条路也照亮 —— 它的血条被 `不屈` 单次 300 / 每秒 10% 上限夹着，
 * 「掉的比预期快」与「掉的比预期慢」都只能从原始伤害 / 夹取后的值 / 扣血后 hp 三者对照看出来。
 *
 * 背景：试玩页出现「火行 / 土行神使满血瞬间消失」，静态排查排掉了所有能打出这个量级
 * 伤害的路径（召雷符不打神使、斩阎罗当时还没拿到），剩下的嫌疑是「对象被判 inactive」
 * 这条非伤害路径。要区分是「掉血掉死的」还是「对象被停用"判死"的」，只能抓运行时。
 *
 * 开启方式（任一即可，未开启时**零开销**：判断在最前，不做任何字符串拼接）：
 *   · `npm run dev` —— `import.meta.env.DEV` 为真，自动开；
 *   · 线上 / 试玩页在地址后加 `?envoylog=1`，例如 `.../index.html?envoylog=1`。
 *
 * 日志同时进 console 与 `window.__envoyTrace`（保留最近 300 条）。
 * 明天复现后，直接 `copy(JSON.stringify(__envoyTrace))` 发出来即可。
 *
 * 2026-12-12 第二批（追「满血暴毙」的调用方）：`isDead` 改成访问器，于是
 *   · `isDead-set`   —— 判死标志**被置真那一刻**的血量 + 8 帧调用栈（决定性证据）；
 *   · `isDead-with-hp` —— 标志已真但血条仍有血，只报一次（现场确认）；
 *   · `envoy-lethal` —— 走的正常致命分支时补上原始值 / 净值 / 来源；
 *   · `setActive(false)` / `destroy` 也各带上调用栈，看清是谁在销毁。
 * 栈里的函数名在生产构建会被压短，但 `文件:行:列` 不变，位置足以对回源码。
 */

const MAX_ENTRIES = 300;

interface TraceEntry {
  /** 相对页面加载的毫秒数，能对上「刚出现就死」的时机 */
  ms: number;
  tag: string;
  data: Record<string, unknown>;
}

let enabled: boolean | null = null;
let entries: TraceEntry[] = [];
const t0 = typeof performance !== 'undefined' ? performance.now() : 0;

/** 是否开启诊断。结果缓存一次：URL 不会中途变化。 */
export function envoyTraceOn(): boolean {
  if (enabled !== null) return enabled;
  let on = false;
  try {
    // dev 构建自动开；生产构建里这一支会被 vite 折成 false
    // （项目没引 vite/client 类型，这里按形状取，避免 tsconfig 改动）
    const env = (import.meta as unknown as { env?: { DEV?: boolean } }).env;
    if (env?.DEV) on = true;
    if (!on && typeof location !== 'undefined' && typeof URLSearchParams !== 'undefined') {
      on = new URLSearchParams(location.search).get('envoylog') === '1';
    }
  } catch {
    on = false;
  }
  enabled = on;
  if (on && typeof window !== 'undefined') {
    (window as unknown as { __envoyTrace: TraceEntry[] }).__envoyTrace = entries;
  }
  return on;
}

/**
 * 抓一小段调用栈，给「没有伤害痕迹的状态翻转」定位调用方。
 *
 * 为什么需要：`isDead` 这类标志被置真时，血量、飘字、命中日志一个都不会留下，
 * 光靠数值对照永远追不到是谁动的手（2026-12-12「满血暴毙」就是这么卡住的）。
 *
 * 生产构建是压缩过的，函数名会被改短，但 `文件:行:列` 不会变 —— 有了位置就能对回源码。
 * 只在 `envoyTraceOn()` 为真时调用，未开启时不会构造 Error，零开销。
 *
 * @param depth 保留几帧（不含 `traceStack` 自身）
 */
export function traceStack(depth = 6): string[] {
  const raw = new Error().stack;
  if (!raw) return [];
  const lines = raw.split('\n');
  const out: string[] = [];
  for (let i = 1; i < lines.length && out.length < depth; i++) {
    const s = lines[i].trim();
    // 跳过本函数自己的那一帧
    if (!s.startsWith('at ') || s.includes('traceStack')) continue;
    out.push(s.slice(3));
  }
  return out;
}

/** 记一条。`data` 里的数值请调用方自己取整，避免日志里出现长浮点。 */
export function envoyTrace(tag: string, data: Record<string, unknown>): void {
  if (!envoyTraceOn()) return;
  const entry = { ms: Math.round(((typeof performance !== 'undefined' ? performance.now() : 0) - t0)), tag, data };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();
  // eslint-disable-next-line no-console
  console.log(`[诊断] ${tag}`, data);
}
