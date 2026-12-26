import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

/**
 * 任务列表勾选框。
 *
 * gfm 只把 `- [ ]` 解析成 list_item 上的 `checked` 属性，官方组件要么渲染 `☑/□`
 * 字形（不可聚焦），要么把整个列表换成块样式，都不合适。
 * 这里用 widget 装饰器在 list_item 内容开头插一个真 checkbox：DOM 结构、li 属性、
 * markdown 序列化都不动，勾选走 ProseMirror 事务，可撤销。
 *
 * 性能关键：装饰集是 state field，事务来了增量映射（DecorationSet.map），
 * 只重扫受影响的区间 —— 不能用 props.decorations 每次全量重建：
 * widget key 带位置，文档前部打一个字，后面所有 checkbox 的 key 全变、DOM 全毁重建，
 * 746KB 文档实测这一项就是 500ms/键。
 */

const key = new PluginKey<DecorationSet>('inkmarkTaskCheckbox')

function isTaskItem(node: PMNode): boolean {
  return (
    node.type.name === 'list_item' &&
    node.attrs.checked !== null &&
    node.attrs.checked !== undefined
  )
}

function checkboxDeco(pos: number, node: PMNode): Decoration {
  return Decoration.widget(
    pos + 1,
    (view, getPos) => makeCheckbox(view, getPos, Boolean(node.attrs.checked)),
    // key 里带上 checked：key 相同就会复用旧 DOM，勾选变了要重建（代价只是丢一下焦点框）。
    // 位置不进 key：增量映射保持装饰对象不变，位置变化不该导致重建
    { side: -1, key: `inkmark-task-${node.attrs.checked ? 1 : 0}` },
  )
}

function scanAll(doc: PMNode): DecorationSet {
  const decos: Decoration[] = []
  doc.descendants((node, pos) => {
    if (isTaskItem(node)) decos.push(checkboxDeco(pos, node))
    return true
  })
  return DecorationSet.create(doc, decos)
}

export const taskCheckboxPlugin = $prose(
  () =>
    new Plugin({
      key,
      state: {
        init: (_, { doc }) => scanAll(doc),
        apply(tr, set, _old, newState) {
          if (!tr.docChanged) return set
          // 多步事务（replaceAll/undo）坐标换算容易错，直接全量重扫（一次也就十几毫秒）
          if (tr.mapping.maps.length > 8) return scanAll(newState.doc)
          // 先整体映射：没被动过的装饰保持原对象，widget DOM 才能复用
          let decos = set.map(tr.mapping, tr.doc)
          // 只重扫被这次事务碰过的区间；每步的新坐标要先穿过后续的 stepMap 才是最终文档坐标
          const maps = tr.mapping.maps
          const ranges: Array<[number, number]> = []
          for (let i = 0; i < maps.length; i++) {
            maps[i].forEach((_oS, _oE, nS, nE) => {
              let from = nS
              let to = nE
              for (let j = i + 1; j < maps.length; j++) {
                from = maps[j].map(from, -1)
                to = maps[j].map(to, 1)
              }
              ranges.push([from, to])
            })
          }
          // 空 map 的 step（如 setNodeAttribute）产不出范围，退化到全量重扫，别留旧装饰
          if (!ranges.length) return scanAll(newState.doc)
          for (const [from, to] of ranges) {
            // 清掉区间内的旧装饰（已不再是任务项的，或已删掉的）
            const stale = decos.find(from, to)
            if (stale.length) decos = decos.remove(stale)
            const add: Decoration[] = []
            newState.doc.nodesBetween(from, to, (node, pos) => {
              if (isTaskItem(node)) {
                // 注意：任务项的旧装饰在内容开头，可能在变更区间之外（打字在后面），
                // 必须按节点范围清，否则同一项会挂出两个勾选框
                const olds = decos.find(pos, pos + node.nodeSize)
                if (olds.length) decos = decos.remove(olds)
                add.push(checkboxDeco(pos, node))
                // 继续下钻：任务项里可能嵌套子任务列表，上面的范围清理已经把子任务装饰一起删掉了
              }
              return true
            })
            if (add.length) decos = decos.add(newState.doc, add)
          }
          return decos
        },
      },
      props: {
        decorations(state) {
          return key.getState(state)
        },
      },
    }),
)

function makeCheckbox(
  view: EditorView,
  getPos: () => number | undefined,
  checked: boolean,
): HTMLElement {
  const input = document.createElement('input')
  input.type = 'checkbox'
  input.className = 'task-checkbox'
  input.checked = checked
  // 点勾选框不该连带把光标挪过来
  input.addEventListener('mousedown', (e) => e.preventDefault())
  input.addEventListener('change', () => {
    const at = getPos()
    if (at === undefined) return
    const node = view.state.doc.nodeAt(at - 1)
    if (!node || node.attrs.checked === null || node.attrs.checked === undefined) return
    view.dispatch(
      view.state.tr.setNodeMarkup(at - 1, undefined, {
        ...node.attrs,
        checked: input.checked,
      }),
    )
  })
  return input
}
