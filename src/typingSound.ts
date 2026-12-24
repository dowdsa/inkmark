/**
 * 打字音效（偏好设置 → 编辑器 → 打字音效）：WebAudio 合成一声很短的键帽点击声，
 * 不依赖任何音频资源文件。每次 new AudioContext 很贵，懒建一个复用（需用户手势后才会解锁）。
 */
let ctx: AudioContext | null = null

export function playTypingSound(): void {
  try {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
    if (!AC) return
    if (!ctx) ctx = new AC()
    if (ctx.state === 'suspended') void ctx.resume().catch(() => {})
    const t = ctx.currentTime
    // 短暂的噪声脉冲 + 低频敲击，听起来像机械键盘的轻响
    const len = Math.floor(ctx.sampleRate * 0.025)
    const buf = ctx.createBuffer(1, len, ctx.sampleRate)
    const data = buf.getChannelData(0)
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 3
    }
    const src = ctx.createBufferSource()
    src.buffer = buf
    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.045, t)
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.025)
    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.value = 1700 + Math.random() * 500
    filter.Q.value = 1.1
    src.connect(filter).connect(gain).connect(ctx.destination)
    src.start(t)
  } catch {
    /* 音频被策略禁止时静默忽略 */
  }
}
