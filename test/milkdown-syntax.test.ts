/**
 * Milkdown 层（mdast → ProseMirror → mdast）的往返回归锁：
 * 走真实 `structureSchemas.ts` 的 PM schema + `syntaxRemark.ts` 的 remark 插件，
 * 覆盖下划线嵌套/首尾空格、`[TOC]`、引用链接/定义、脚注。
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import { Container, Clock, Ctx } from '@milkdown/ctx'
import {
  nodesCtx,
  marksCtx,
  remarkCtx,
  remarkPluginsCtx,
  remarkStringifyOptionsCtx,
} from '@milkdown/core'
import { Schema } from '@milkdown/kit/prose/model'
import type { Node as PMNode } from '@milkdown/kit/prose/model'
import { ParserState, SerializerState } from '@milkdown/kit/transformer'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm, remarkGFMPlugin } from '@milkdown/kit/preset/gfm'
import { remark } from 'remark'
import type { Root } from 'mdast'
import type { Processor } from 'unified'
import { $remark } from '@milkdown/kit/utils'
import { syntaxRemarkPlugins, type SyntaxSwitches } from '../src/editor/syntaxRemark.ts'
import {
  underlineSchema,
  linkReferenceSchema,
  linkDefinitionSchema,
  tocSchema,
} from '../src/editor/structureSchemas.ts'

/** unified 的 Processor.use() 会把泛型放宽，运行时仍是同一个处理器对象；收口成具名类型供 ParserState 使用 */
type RemarkPipeline = Processor<Root, undefined, undefined, Root, string>

const DEFAULT_SWITCHES: SyntaxSwitches = {
  highlight: false,
  subscript: false,
  superscript: false,
  math: false,
  diagram: false,
  emoji: false,
  autoLink: true,
}

async function buildHeadless(switches: Partial<SyntaxSwitches> = {}) {
  const ctx = new Ctx(new Container(), new Clock())
  // 无头环境没有真实插件生命周期，跳过 Milkdown 的 timer 等待
  Object.assign(ctx, { wait: async () => {}, waitTimers: async () => {} })
  ctx
    .inject(remarkCtx, remark())
    .inject(nodesCtx, [])
    .inject(marksCtx, [])
    .inject(remarkPluginsCtx, [])
    .inject(remarkStringifyOptionsCtx, { handlers: {} })

  const remarkParts = new Set([remarkGFMPlugin, ...remarkGFMPlugin])
  const items = [
    ...commonmark.flat(),
    ...gfm.flat(),
    underlineSchema,
    linkReferenceSchema,
    linkDefinitionSchema,
    tocSchema,
  ].flat()
  for (let pass = 0; pass < 2; pass++) {
    for (const item of items) {
      if (remarkParts.has(item)) continue
      const fn: unknown = Array.isArray(item) ? item[0] : item
      if (typeof fn !== 'function') continue
      try {
        const res = (fn as (c: Ctx) => unknown)(ctx)
        if (typeof res === 'function') await res()
      } catch {
        // DOM/视图类插件在无头环境下缺 slice（nodeViewCtx/markViewCtx 等），跳过即可
      }
    }
  }

  const [register, transformFactory] = syntaxRemarkPlugins({ ...DEFAULT_SWITCHES, ...switches })
  const syntaxPlugin = $remark('inkmarkSyntax', () => {
    const transform = transformFactory()
    return function (this: ThisParameterType<typeof register>) {
      register.call(this)
      return transform
    }
  })
  for (const part of syntaxPlugin) {
    const fn: unknown = Array.isArray(part) ? part[0] : part
    if (typeof fn !== 'function') continue
    const res = (fn as (c: Ctx) => unknown)(ctx)
    if (typeof res === 'function') await res()
  }
  let processor: RemarkPipeline = remark()
  for (const plug of ctx.get(remarkPluginsCtx)) {
    // 类型系统层面 unified 放宽了 Processor 泛型，运行时就是同一个处理器实例
    processor = processor.use(plug.plugin, plug.options) as unknown as RemarkPipeline
  }
  const schema = new Schema({
    nodes: Object.fromEntries(ctx.get(nodesCtx)),
    marks: Object.fromEntries(ctx.get(marksCtx)),
  })
  const parser = ParserState.create(schema, processor)
  const serializer = SerializerState.create(schema, processor)
  return {
    schema,
    parse: (md: string): PMNode => parser(md),
    serialize: (doc: PMNode): string => serializer(doc),
  }
}

function collectNodes(doc: PMNode): { node: PMNode; pos: number }[] {
  const out: { node: PMNode; pos: number }[] = []
  doc.descendants((node, pos) => {
    out.push({ node, pos })
    return true
  })
  return out
}

test('下划线 <u>…</u> 解析为 underline mark 并原样写回', async () => {
  const h = await buildHeadless()
  const doc = h.parse('<u>下划线</u>\n')
  const text = collectNodes(doc).find(({ node }) => node.isText && node.text === '下划线')
  assert.ok(text, '应找到「下划线」文本节点')
  assert.ok(text.node.marks.some((m) => m.type.name === 'underline'))
  assert.equal(h.serialize(doc), '<u>下划线</u>\n')
})

test('下划线嵌套 <u>a <u>b</u> c</u> 整段都在 mark 内且往返幂等', async () => {
  const h = await buildHeadless()
  const doc1 = h.parse('<u>a <u>b</u> c</u>\n')
  const underlined = collectNodes(doc1)
    .filter(({ node }) => node.isText)
    .map(({ node }) => ({
      text: node.text,
      underlined: node.marks.some((m) => m.type.name === 'underline'),
    }))
  assert.deepEqual(
    underlined.map((u) => u.text).join(''),
    'a b c',
  )
  assert.ok(
    underlined.every((u) => u.underlined),
    '嵌套下划线的三段文字都应带 underline mark',
  )
  const out1 = h.serialize(doc1)
  assert.equal(out1, '<u>a b c</u>\n')
  const out2 = h.serialize(h.parse(out1))
  assert.equal(out2, out1)
})

test('下划线首尾空格不进入 mark，也不退化成硬换行，两次往返文档相等', async () => {
  const h = await buildHeadless()
  const input = '<u>  首尾  </u>\n\n下一段\n'
  const doc1 = h.parse(input)
  const textNodes = collectNodes(doc1).filter(({ node }) => node.isText)
  const inner = textNodes.find(({ node }) => node.text === '首尾')
  assert.ok(inner?.node.marks.some((m) => m.type.name === 'underline'), '正文应在 underline mark 内')
  for (const { node } of textNodes) {
    if (node.text !== '首尾' && node.text?.trim() === '') {
      assert.ok(
        !node.marks.some((m) => m.type.name === 'underline'),
        `纯空白不应带 underline：${JSON.stringify(node.text)}`,
      )
    }
  }
  // 末尾两个空格如果被写成行尾空白，第二段会变成同一段里的硬换行
  assert.equal(doc1.childCount, 2, '两个段落，末尾空格没有把下一段吞成硬换行')
  const out1 = h.serialize(doc1)
  const doc2 = h.parse(out1)
  assert.ok(doc1.eq(doc2), `文档往返应相等：out=${JSON.stringify(out1)}`)
  assert.equal(h.serialize(doc2), out1)
})

test('[TOC] 识别为 toc 块节点并原样写回（不被转义成 \\[TOC]）', async () => {
  const h = await buildHeadless()
  const doc = h.parse('[TOC]\n\n正文\n')
  const toc = collectNodes(doc).find(({ node }) => node.type.name === 'toc')
  assert.ok(toc, '应解析出 toc 节点')
  const out = h.serialize(doc)
  assert.equal(out, '[TOC]\n\n正文\n')
  assert.ok(!out.includes('\\[TOC]'))
})

test('引用链接 [文字][ref] 与定义 [ref]: url 保留并原样写回', async () => {
  const h = await buildHeadless()
  const input = '前文 [链接文字][ref1] 后文\n\n[ref1]: https://example.com\n'
  const doc1 = h.parse(input)
  const nodes = collectNodes(doc1)
  const refText = nodes.find(({ node }) => node.isText && node.text === '链接文字')
  assert.ok(refText, '应找到链接文字')
  const refMark = refText.node.marks.find((m) => m.type.name === 'link_reference')
  assert.ok(refMark, '链接文字应带 link_reference mark')
  assert.equal(refMark.attrs.label, 'ref1')
  const def = nodes.find(({ node }) => node.type.name === 'link_definition')
  assert.ok(def, '应保留 link_definition 节点')
  assert.equal(def.node.attrs.label, 'ref1')
  assert.equal(def.node.attrs.url, 'https://example.com')
  const out1 = h.serialize(doc1)
  assert.equal(out1, input)
  const doc2 = h.parse(out1)
  assert.ok(doc1.eq(doc2))
})

test('没有对应定义的引用链接不会让解析报错，往返语义无损且稳定', async () => {
  const h = await buildHeadless()
  const input = '见 [文字][不存在] 处\n'
  const doc1 = h.parse(input)
  // 无对应定义的 [文字][不存在] 在 CommonMark 里就是字面文本；mdast 序列化会对 `[` 做无害转义
  const out1 = h.serialize(doc1)
  assert.ok(out1.includes('文字') && out1.includes('不存在'), out1)
  const doc2 = h.parse(out1)
  assert.ok(doc1.eq(doc2))
  assert.equal(h.serialize(doc2), out1)
})

test('脚注 [^1] 与定义 [^1]: … 经 gfm schema 往返一致', async () => {
  const h = await buildHeadless()
  const input = '正文[^1]\n\n[^1]: 脚注内容\n'
  const doc1 = h.parse(input)
  const nodes = collectNodes(doc1)
  assert.ok(nodes.some(({ node }) => node.type.name === 'footnote_reference'), '应有 footnote_reference')
  assert.ok(nodes.some(({ node }) => node.type.name === 'footnote_definition'), '应有 footnote_definition')
  const out1 = h.serialize(doc1)
  assert.equal(out1, input)
  const doc2 = h.parse(out1)
  assert.ok(doc1.eq(doc2))
})
