// @rokt33r/js-sequence-diagrams 是 UMD bundle，没有类型声明（npm 上也没有 @types）。
// 我们只用到 Diagram.parse(code).drawSVG(el) 这一个入口，按这个形状声明即可。
declare module '@rokt33r/js-sequence-diagrams' {
  export interface SequenceDiagramChart {
    drawSVG: (el: HTMLElement, options?: unknown) => void
  }
  const Diagram: {
    parse: (source: string) => SequenceDiagramChart
  }
  export default Diagram
}

// 下面两个是 js-sequence-diagrams 的运行时依赖，我们动态 import 后挂到全局给它用。
// 只需要「拿到默认导出」这一点形状，所以本地声明比装 @types 更省。
declare module 'underscore' {
  const underscore: unknown
  export default underscore
}

declare module 'raphael' {
  const raphael: unknown
  export default raphael
}
