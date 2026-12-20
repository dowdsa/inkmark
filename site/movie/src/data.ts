/**
 * 官网 perf 段的演示片：把「三个每键 O(n) 热点逐个拆掉」画成一条下降曲线。
 *
 * 数据不是编的，全部来自实测（改前改后同一台机器、软件渲染、无头 Chromium）：
 *   3922 → 3433 → 785 → 220 ms/键，出处 commit 3667d68 与 scripts/ui-probe/perf.cjs。
 *   复跑：npm run dev 之后 `node scripts/ui-probe/perf.cjs 30`。
 * 配色抄站点自己的 :root（site/src/styles.css），别在这儿另起一套，否则两边会漂。
 */
export const DATA = [
  { ms: 3922, tag: '起点', note: '每键全量序列化 markdown' },
  { ms: 3433, tag: '①', note: 'O(1) 变化通知 + 去抖序列化' },
  { ms: 785, tag: '②', note: '只给当前块挂 node decoration' },
  { ms: 220, tag: '③', note: '勾选框装饰集改增量映射' },
] as const

export const PALETTE = {
  bg: '#050508',
  fg: '#f0f4f8',
  dim: '#8b95a1',
  faint: '#48505a',
  grid: 'rgba(255,255,255,0.08)',
  accent: '#58a6ff',
  accent2: '#a855f7',
  pink: '#ff6b9d',
  mono: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  sans: "'Helvetica Neue', Helvetica, Arial, 'PingFang SC', 'Microsoft YaHei', sans-serif",
}
