/**
 * 官网 perf 段的实测数据：把「三个每键 O(n) 热点逐个拆掉」画成一条下降曲线。
 *
 * 数据不是编的，全部来自实测（改前改后同一台机器、软件渲染、无头 Chromium）：
 *   3922 → 3433 → 785 → 220 ms/键，出处 commit 3667d68 与 scripts/ui-probe/perf.cjs。
 *   复跑：npm run dev 之后 `node scripts/ui-probe/perf.cjs 30`。
 */
export const PERF_DATA = [
  { msPerKey: 3922, tag: '起点' },
  { msPerKey: 3433, tag: '①' },
  { msPerKey: 785, tag: '②' },
  { msPerKey: 220, tag: '③' },
] as const

export const BENCH_DOC_SIZE = '746KB'
export const BENCH_KEYS = 30
export const PERF_BEFORE_MS = Math.max(...PERF_DATA.map((item) => item.msPerKey))
export const PERF_AFTER_MS = Math.min(...PERF_DATA.map((item) => item.msPerKey))
export const PERF_SPEEDUP = Math.max(1, Math.floor(PERF_BEFORE_MS / PERF_AFTER_MS))
