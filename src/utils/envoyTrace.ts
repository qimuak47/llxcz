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

/** 记一条。`data` 里的数值请调用方自己取整，避免日志里出现长浮点。 */
export function envoyTrace(tag: string, data: Record<string, unknown>): void {
  if (!envoyTraceOn()) return;
  const entry = { ms: Math.round(((typeof performance !== 'undefined' ? performance.now() : 0) - t0)), tag, data };
  entries.push(entry);
  if (entries.length > MAX_ENTRIES) entries.shift();
  // eslint-disable-next-line no-console
  console.log(`[诊断] ${tag}`, data);
}
