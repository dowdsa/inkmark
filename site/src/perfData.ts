/**
 * 官网 perf 段的实测数据：把「三个每键 O(n) 热点逐个拆掉」画成一条下降曲线。
 *
 * 数据不是编的，全部来自实测（改前改后同一台机器、软件渲染、无头 Chromium）：
 *   3922 → 3433 → 785 → 220 ms/键，出处 commit 3667d68 与 scripts/ui-probe/perf.cjs。
 *   复跑：npm run dev 之后 `node scripts/ui-probe/perf.cjs 30`。
 */
export const DATA = [
  { ms: 3922, tag: '起点', note: '每键全量序列化 markdown' },
  { ms: 3433, tag: '①', note: 'O(1) 变化通知 + 去抖序列化' },
  { ms: 785, tag: '②', note: '只给当前块挂 node decoration' },
  { ms: 220, tag: '③', note: '勾选框装饰集改增量映射' },
] as const
