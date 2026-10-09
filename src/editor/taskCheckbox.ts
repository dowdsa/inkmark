import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import type { EditorView } from '@milkdown/kit/prose/view'
import { Decoration, DecorationSet } from '@milkdown/kit/prose/view'
import { $prose } from '@milkdown/kit/utils'

/**
 * 任务列表勾选框。
 *
 * gfm 只把 `- [ ]` 解析成 list_item 上的 `checked` 属性，官方组件要么渲染 `☑/□`
 * 字形（不可聚焦），要么把整个列表换成块样式，都不合适。
 * 这里用 widget 装饰器在 list_item 内容开头插一个真 checkbox：DOM 结构、li 属性、
 * markdown 序列化都不动，勾选走 ProseMirror 事务，可撤销。
 */
export const taskCheckboxPlugin = $prose(
  () =>
    new Plugin({
      key: new PluginKey('inkmarkTaskCheckbox'),
      props: {
        decorations(state) {
          const decos: Decoration[] = []
          state.doc.descendants((node, pos) => {
            if (node.type.name !== 'list_item' || node.attrs.checked == null)
              return true
            decos.push(
              Decoration.widget(
                pos + 1,
                (view, getPos) =>
                  makeCheckbox(view, getPos, Boolean(node.attrs.checked)),
                // key 里带上 checked：key 相同就会复用旧 DOM，撤销等外部改回 checked 时
                // 输入框会停在旧状态；重建 DOM 的代价只是丢一下焦点框
                { side: -1, key: `inkmark-task-${pos}-${node.attrs.checked}` },
              ),
            )
            return true
          })
          return DecorationSet.create(state.doc, decos)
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
    if (at == null) return
    const node = view.state.doc.nodeAt(at - 1)
    if (!node || node.attrs.checked == null) return
    view.dispatch(
      view.state.tr.setNodeMarkup(at - 1, undefined, {
        ...node.attrs,
        checked: input.checked,
      }),
    )
  })
  return input
}
