// @rokt33r/js-sequence-diagrams 是 UMD bundle，没有类型声明（npm 上也没有 @types）。
// 我们只用到 Diagram.parse(code).drawSVG(el) 这一个入口，按这个形状声明即可。
declare module '@rokt33r/js-sequence-diagrams' {
  export interface SequenceDiagramChart {
    drawSVG: (el: HTMLElement) => void
  }
  export interface SequenceDiagramModule {
    parse: (source: string) => SequenceDiagramChart
  }
  const Diagram: SequenceDiagramModule
  export default Diagram
}

// 下面两个是 js-sequence-diagrams 的运行时依赖，我们动态 import 后挂到全局给它用。
// 只需要「拿到默认导出」这一点形状，所以本地声明比装 @types 更省。
// 注意：这两个 ambient 声明会遮蔽未来可能安装的 @types/underscore / @types/raphael；
// 若以后要装 @types/*，必须先删掉下面两个 declare module 块，否则真实类型不可见。
// 也注意版本差异：package.json 提升的是 underscore ^1.13.8 / raphael ^2.3.0，
// 而 @rokt33r/js-sequence-diagrams 原本针对嵌套的 underscore ~1.4.x，全局 `_` 实际是 1.13.8，
// 这里只声明「拿默认导出」，不保证旧 bundle 与该运行时版本兼容。
declare module 'underscore' {
  const underscore: unknown
  export default underscore
}

declare module 'raphael' {
  const raphael: unknown
  export default raphael
}
