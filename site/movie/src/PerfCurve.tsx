import { AbsoluteFill, interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { DATA, PALETTE } from './data'

const W = 1280
const H = 720
const PLOT = { left: 152, right: 1216, top: 168, bottom: 524 }
const AXIS_MAX = 4000
const STEP = 40 // 每根柱子的出场间隔
const PER_BAR = 34 // 单根柱子的生长时长

const yOf = (ms: number) => PLOT.bottom - (ms / AXIS_MAX) * (PLOT.bottom - PLOT.top)
const xOf = (i: number) => {
  const slot = (PLOT.right - PLOT.left) / DATA.length
  return PLOT.left + slot * (i + 0.5)
}

export const PerfCurve: React.FC = () => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()

  return (
    <AbsoluteFill
      style={{
        background: `radial-gradient(1200px 700px at 22% -10%, #0d1524 0%, ${PALETTE.bg} 62%)`,
        fontFamily: PALETTE.sans,
        color: PALETTE.fg,
      }}
    >
      <Header />
      <Grid />
      {DATA.map((d, i) => (
        <Bar key={d.tag} index={i} ms={d.ms} tag={d.tag} note={d.note} frame={frame} fps={fps} />
      ))}
      <Connector frame={frame} />
      <Verdict frame={frame} fps={fps} />
      <Footnote frame={frame} />
    </AbsoluteFill>
  )
}

const Header: React.FC = () => (
  <div style={{ position: 'absolute', left: 64, top: 44 }}>
    {/* 站点的这一节自己有 kicker 和条件说明，片子里再写一遍就是重复；条件放在图注里 */}
    <div style={{ fontSize: 40, fontWeight: 800, marginTop: 6, letterSpacing: -0.5 }}>
      每键输入延迟，一个热点一个热点地拆
    </div>
  </div>
)

const Grid: React.FC = () => (
  <>
    {[0, 1000, 2000, 3000, 4000].map((v) => (
      <div key={v}>
        <div
          style={{
            position: 'absolute',
            left: PLOT.left,
            right: W - PLOT.right,
            top: yOf(v),
            height: 1,
            background: v === 0 ? PALETTE.grid : 'rgba(255,255,255,0.05)',
          }}
        />
        <div
          style={{
            position: 'absolute',
            left: 40,
            top: yOf(v) - 8,
            width: PLOT.left - 56,
            textAlign: 'right',
            fontFamily: PALETTE.mono,
            fontSize: 12,
            color: PALETTE.faint,
          }}
        >
          {v}
        </div>
      </div>
    ))}
    <div
      style={{
        position: 'absolute',
        left: 40,
        top: PLOT.top - 22,
        width: PLOT.left - 56,
        textAlign: 'right',
        fontFamily: PALETTE.mono,
        fontSize: 11,
        color: PALETTE.faint,
        whiteSpace: 'nowrap',
      }}
    >
      ms/键
    </div>
  </>
)

const Bar: React.FC<{
  index: number
  ms: number
  tag: string
  note: string
  frame: number
  fps: number
}> = ({ index, ms, tag, note, frame, fps }) => {
  const grow = spring({
    frame: frame - (20 + index * STEP),
    fps,
    config: { damping: 18, stiffness: 120, mass: 0.7 },
  })
  if (grow <= 0.001) return null

  const full = PLOT.bottom - yOf(ms)
  const h = full * grow
  const top = PLOT.bottom - h
  const barW = 96
  const label = interpolate(grow, [0.35, 1], [0, 1], { extrapolateLeft: 'clamp' })

  return (
    <>
      <div
        style={{
          position: 'absolute',
          left: xOf(index) - barW / 2,
          top,
          width: barW,
          height: h,
          borderRadius: '6px 6px 0 0',
          background:
            index === DATA.length - 1
              ? `linear-gradient(180deg, ${PALETTE.accent} 0%, rgba(88,166,255,0.25) 100%)`
              : `linear-gradient(180deg, rgba(168,85,247,${0.75 - index * 0.12}) 0%, rgba(168,85,247,0.12) 100%)`,
          boxShadow: index === DATA.length - 1 ? `0 0 42px ${PALETTE.accent}44` : 'none',
        }}
      />
      <div
        style={{
          position: 'absolute',
          left: xOf(index) - 80,
          top: Math.max(118, top - 36),
          width: 160,
          textAlign: 'center',
          fontFamily: PALETTE.mono,
          fontSize: 26,
          fontWeight: 700,
          opacity: label,
          color: index === DATA.length - 1 ? PALETTE.accent : PALETTE.fg,
        }}
      >
        {Math.round(ms * grow)}
      </div>
      <div
        style={{
          position: 'absolute',
          left: xOf(index) - 110,
          top: PLOT.bottom + 18,
          width: 220,
          textAlign: 'center',
          opacity: label,
        }}
      >
        <div style={{ fontFamily: PALETTE.mono, fontSize: 14, color: PALETTE.accent2 }}>{tag}</div>
        <div style={{ fontSize: 14.5, color: PALETTE.dim, marginTop: 4, lineHeight: 1.35 }}>
          {note}
        </div>
      </div>
    </>
  )
}

/** 柱顶之间的下降线：全部柱子长好后一次性画过去 */
const Connector: React.FC<{ frame: number }> = ({ frame }) => {
  const start = 20 + (DATA.length - 1) * STEP + PER_BAR
  const t = interpolate(frame, [start, start + 46], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  if (t <= 0) return null

  const pts = DATA.map((d, i) => [xOf(i), yOf(d.ms) - 4] as const)
  const segs = pts.slice(1).map((p, i) => {
    const q = pts[i]
    const total = Math.hypot(p[0] - q[0], p[1] - q[1])
    const per = total / (pts.length - 1)
    const drawn = Math.max(0, Math.min(total, t * (total * (pts.length - 1)) - per * i))
    return { from: q, to: p, drawn, total }
  })

  return (
    <svg width={W} height={H} style={{ position: 'absolute', inset: 0 }}>
      {segs.map((s, i) => {
        const k = s.total ? s.drawn / s.total : 0
        const x = s.from[0] + (s.to[0] - s.from[0]) * k
        const y = s.from[1] + (s.to[1] - s.from[1]) * k
        return (
          <line
            key={i}
            x1={s.from[0]}
            y1={s.from[1]}
            x2={x}
            y2={y}
            stroke="rgba(240,244,248,0.5)"
            strokeWidth={2}
            strokeDasharray="7 6"
          />
        )
      })}
    </svg>
  )
}

const Verdict: React.FC<{ frame: number; fps: number }> = ({ frame, fps }) => {
  const pop = spring({ frame: frame - 214, fps, config: { damping: 13, stiffness: 150 } })
  if (pop <= 0.001) return null
  // 和站点 perf 段那张卡保持一致（3922/220 = 17.8，页面取整为 17，别在这儿四舍五入成 18）
  const ratio = Math.floor(DATA[0].ms / DATA[DATA.length - 1].ms)

  return (
    <div
      style={{
        position: 'absolute',
        right: 72,
        top: 176,
        textAlign: 'right',
        transform: `scale(${0.86 + pop * 0.14})`,
        opacity: Math.min(1, pop * 1.4),
      }}
    >
      <div
        style={{
          fontSize: 92,
          fontWeight: 800,
          letterSpacing: -3,
          background: `linear-gradient(135deg, ${PALETTE.accent} 0%, ${PALETTE.accent2} 55%, ${PALETTE.pink} 100%)`,
          WebkitBackgroundClip: 'text',
          backgroundClip: 'text',
          WebkitTextFillColor: 'transparent',
        }}
      >
        {ratio}×
      </div>
      <div style={{ fontSize: 17, color: PALETTE.dim, marginTop: -4 }}>
        三次改动，{DATA[0].ms}ms → {DATA[DATA.length - 1].ms}ms
      </div>
    </div>
  )
}

const Footnote: React.FC<{ frame: number }> = ({ frame }) => {
  const on = interpolate(frame, [236, 258], [0, 1], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })
  return (
    <div
      style={{
        position: 'absolute',
        left: 64,
        right: 64,
        bottom: 34,
        opacity: on,
        fontSize: 14.5,
        color: PALETTE.faint,
        fontFamily: PALETTE.mono,
      }}
    >
      剩余 ~200ms 里 81% 是浏览器排版与绘制，不在我们的 JS 里 ·
      数据可用 scripts/ui-probe/perf.cjs 同机复跑
    </div>
  )
}
