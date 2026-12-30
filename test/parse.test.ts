/**
 * Markdown 扩展语法的解析层单测（node 内置 test runner，零新增依赖）。
 *
 * 跑的是 `src/editor/syntaxRemark.ts` 里**真的**注册函数，不是复制的逻辑 —— GFM 基础语法
 * 由 registerSyntaxExtensions 显式注册（不再走 remark-gfm 的后处理补丁），所以这里同时锁住：
 *   ① 单波浪线 ~2~ 保持字面文本（删除线只认 ~~x~~）；
 *   ② 自动链接开关对 http(s) / www / email 三种字面量的解析与序列化行为。
 *
 * 跑法：npm test
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { remark } from 'remark'
import remarkStringify from 'remark-stringify'
import type { Processor } from 'unified'
import { preprocessImageSizeSyntax, postprocessImageSizeSyntax, preprocessUnicodePunctuation, syntaxRemarkPlugins, type SyntaxSwitches } from '../src/editor/syntaxRemark.ts'
import { parseShellArgs } from '../src/shellArgs.ts'

const sw = (patch: Partial<SyntaxSwitches> = {}): SyntaxSwitches => ({
  highlight: false,
  subscript: false,
  superscript: false,
  math: false,
  diagram: false,
  ...patch,
})

/** 和 App 里一样的管线：扩展语法注册（含受控 GFM，不再单独注册 remark-gfm），最后 stringify */
function pipeline(switches: SyntaxSwitches) {
  const [register, transform] = syntaxRemarkPlugins(switches)
  return remark()
    .use(function (this: Processor) {
      register.call(this)
    })
    .use(transform)
    .use(remarkStringify)
}

/** 第一段里行内节点的类型序列（必须 runSync：transformer 只在 run/process 阶段跑，parse 不算） */
function inlineTypes(switches: SyntaxSwitches, md: string): string[] {
  const proc = pipeline(switches)
  const tree = proc.runSync(proc.parse(md)) as unknown as {
    children: { children?: { type: string }[] }[]
  }
  const para = tree.children[0]
  return para.children?.map((c) => c.type) ?? []
}

/** parse → stringify → 再 parse，返回两轮的结果（检查幂等） */
function roundTrip(switches: SyntaxSwitches, md: string): [string, string] {
  const proc = pipeline(switches)
  const once = String(proc.processSync(md)).trimEnd()
  const twice = String(proc.processSync(once)).trimEnd()
  return [once, twice]
}

test('YAML front matter → yaml 节点并原样写回（Typora md-meta-block）', () => {
  const md = '---\ntitle: 第五章 公共支出理论\ntags: [自考, 公共经济学]\n---\n\n# 第五章 公共支出理论\n'
  const proc = pipeline(sw())
  const tree = proc.runSync(proc.parse(md)) as unknown as {
    children: { type: string; value?: string }[]
  }
  assert.equal(tree.children[0].type, 'yaml')
  assert.equal(tree.children[0].value, 'title: 第五章 公共支出理论\ntags: [自考, 公共经济学]')
  const [once, twice] = roundTrip(sw(), md)
  assert.ok(once.startsWith('---\ntitle: 第五章 公共支出理论\n'))
  assert.equal(once, twice)
})

test('下划线 <u>…</u> 解析为 underline 节点并原样写回', () => {
  assert.deepEqual(inlineTypes(sw(), '<u>下划线</u>'), ['underline'])
  const [once, twice] = roundTrip(sw(), '<u>下划线</u>')
  assert.equal(once, '<u>下划线</u>')
  assert.equal(twice, once)
})

test('GFM 单波浪线补丁：开关全关时 ~2~ 是字面文本（不是删除线）', () => {
  // 这条是给 6.5.12 上的保险：补丁失效时 GFM 会把 ~2~ 认成删除线，
  // 保存时归一成 ~~2~~，把用户的文档改脏
  assert.deepEqual(inlineTypes(sw(), 'H~2~O'), ['text'])
  // 保存时字面 ~ 仍会转义成 \~（mdast-util-to-markdown 的内置默认 unsafe 表里就有 `~`，
  // options.unsafe 只能增不能减默认项）。这是语义无损的噪音：重新解析回来还是 H~2~O，
  // 且第二次保存稳定（幂等）—— 所以按现状锁定，别当 bug 修
  const [once, twice] = roundTrip(sw(), 'H~2~O')
  assert.equal(once, 'H\\~2\\~O')
  assert.equal(twice, 'H\\~2\\~O')
})

test('源码里被反斜杠转义的 ~ / ^ 不会被转成下标/上标', () => {
  const switches = sw({ subscript: true, superscript: true })
  const typesWithSource = (md: string) => {
    const proc = pipeline(switches)
    const tree = proc.runSync(proc.parse(md), md) as unknown as {
      children: { children?: { type: string }[] }[]
    }
    return tree.children[0].children?.map((c) => c.type) ?? []
  }
  assert.deepEqual(typesWithSource('H\\~2\\~O'), ['text'])
  assert.deepEqual(typesWithSource('X\\^2\\^'), ['text'])
  assert.deepEqual(roundTrip(switches, 'H\\~2\\~O 与 X\\^2\\^'), [
    'H\\~2\\~O 与 X\\^2\\^',
    'H\\~2\\~O 与 X\\^2\\^',
  ])
  const proc = pipeline(switches)
  assert.equal(String(proc.processSync('H~2~O 与 \\~x\\~')).trim(), 'H~2~O 与 \\~x\\~')
})

test('双波浪线始终是删除线（补丁没把 GFM 的删除线一起干掉）', () => {
  assert.deepEqual(inlineTypes(sw(), '~~删除~~'), ['delete'])
  assert.deepEqual(inlineTypes(sw({ subscript: true }), '~~删除~~'), ['delete'])
})

test('高亮 ==x== → mark，且能原样写回', () => {
  assert.deepEqual(inlineTypes(sw({ highlight: true }), '==重点=='), ['mark'])
  assert.deepEqual(roundTrip(sw({ highlight: true }), '==重点=='), ['==重点==', '==重点=='])
})

test('下标 ~x~ → subscript，且能原样写回（单波浪线归下标）', () => {
  assert.deepEqual(inlineTypes(sw({ subscript: true }), 'H~2~O'), [
    'text',
    'subscript',
    'text',
  ])
  assert.deepEqual(roundTrip(sw({ subscript: true }), 'H~2~O'), ['H~2~O', 'H~2~O'])
})

test('上标 ^x^ → superscript，且能原样写回', () => {
  assert.deepEqual(inlineTypes(sw({ superscript: true }), 'X^2^'), ['text', 'superscript'])
  assert.deepEqual(roundTrip(sw({ superscript: true }), 'X^2^'), ['X^2^', 'X^2^'])
})

test('行内公式 $x$ → inlineMath，且能原样写回', () => {
  assert.deepEqual(inlineTypes(sw({ math: true }), '$E=mc^2$'), ['inlineMath'])
  assert.deepEqual(roundTrip(sw({ math: true }), '$E=mc^2$'), ['$E=mc^2$', '$E=mc^2$'])
})

test('三个语法混排 + 中文：round-trip 稳定、不互相吃', () => {
  const switches = sw({ highlight: true, subscript: true, superscript: true })
  const md = '中文 ==高亮== 与 H~2~O 与 X^2^ 混排'
  assert.deepEqual(inlineTypes(switches, md), [
    'text',
    'mark',
    'text',
    'subscript',
    'text',
    'superscript',
    'text',
  ])
  const [once, twice] = roundTrip(switches, md)
  assert.equal(once, md)
  assert.equal(twice, md)
})

test('下标关着时 ~x~ 不会被拆（开关只对该语法生效）', () => {
  assert.deepEqual(inlineTypes(sw({ superscript: true }), 'H~2~O'), ['text'])
})

test('字面波浪线/插入符不会被打包成语法，也不会被转义搞乱', () => {
  // 单个散落的 ~ 与 ^ 不该配成下标/上标
  assert.deepEqual(inlineTypes(sw({ subscript: true, superscript: true }), '单价约 5~8 元'), ['text'])
  assert.deepEqual(inlineTypes(sw({ subscript: true, superscript: true }), 'a ^ b'), ['text'])
  // 含 $ 但不是公式（math 关）时保持字面
  assert.deepEqual(inlineTypes(sw(), '售价 $5 美元'), ['text'])
})


test('图片无 title 时补成空串，不会被 Milkdown imageSchema 丢掉', () => {
  const proc = pipeline(sw())
  const tree = proc.runSync(proc.parse('![图](assets/pic.png)')) as unknown as {
    children: { children: { type: string; title?: unknown; url?: string }[] }[]
  }
  const para = tree.children[0]
  assert.equal(para.children[0].type, 'image')
  assert.equal(para.children[0].title, '')
  assert.equal(para.children[0].url, 'assets/pic.png')
  // 显式 title 保留
  const proc2 = pipeline(sw())
  const tree2 = proc2.runSync(proc2.parse('![图](assets/pic.png "标题")')) as unknown as {
    children: { children: { title?: unknown }[] }[]
  }
  const p2 = tree2.children[0]
  assert.equal(p2.children[0].title, '标题')
})

test('表情短代码 :smile: → 😄（开关打开时），未知短代码保留原文', () => {
  const out = String(pipeline(sw({ emoji: true })).processSync(':smile: and :not_a_real:')).trim()
  assert.ok(out.includes('😄 and :not_a_real:'), out)
  // 原型链上的名字不能被当成短代码
  const proto = String(pipeline(sw({ emoji: true })).processSync(':constructor: :toString:')).trim()
  assert.equal(proto, ':constructor: :toString:')
  // 开关关着时不转换
  const off = String(pipeline(sw()).processSync(':smile:')).trim()
  assert.equal(off, ':smile:')
})

test('autoLink 未显式传值时默认启用（尾部标点留在链接外）', () => {
  const proc = pipeline(sw())
  const tree = proc.runSync(proc.parse('访问 https://example.com。')) as unknown as {
    children: { children?: { type: string; url?: string; value?: string }[] }[]
  }
  const children = tree.children[0].children ?? []
  const link = children.find((c) => c.type === 'link')
  assert.equal(link?.url, 'https://example.com')
  assert.ok(children.some((c) => c.type === 'text' && c.value === '。'))
})

test('自动把网址转换为链接（autoLink）：关闭时保留裸网址文本，打开时转为链接', () => {
  // 关：http(s)、www、email 都保持文本且 round-trip 不改变、不转义
  const sample = '访问 https://example.com http://a.test www.test.com 联系 me@example.com'
  const off = pipeline(sw({ autoLink: false }))
  assert.equal(String(off.processSync(sample)).trim(), sample)
  assert.deepEqual(inlineTypes(sw({ autoLink: false }), '访问 https://example.com'), ['text'])
  assert.deepEqual(inlineTypes(sw({ autoLink: false }), '访问 www.test.com'), ['text'])
  assert.deepEqual(inlineTypes(sw({ autoLink: false }), '联系 me@example.com'), ['text'])
  // 开：裸网址/邮箱转 link（GFM 自动链接），句末中文标点留在链接外
  const on = pipeline(sw({ autoLink: true }))
  const tree = on.runSync(on.parse(sample)) as unknown as {
    children: { children?: { type: string; url?: string; value?: string }[] }[]
  }
  const para = tree.children[0]
  const links = para.children?.filter((c) => c.type === 'link') ?? []
  assert.equal(links.length, 4)
  assert.deepEqual(
    links.map((l) => l.url),
    ['https://example.com', 'http://a.test', 'http://www.test.com', 'mailto:me@example.com'],
  )
  // 显式链接不受开关影响
  assert.deepEqual(inlineTypes(sw({ autoLink: false }), '[x](https://x.com)'), ['link'])
})

test('写入文件的 Markdown 风格：标题 setext / 无序列表符号 *', () => {
  const [once] = roundTrip(sw({ headingStyle: 'setext', bulletMarker: '*' }), '# Title\n\n- a\n- b\n')
  assert.ok(/^Title\n=+\n/.test(once), once)
  assert.ok(once.includes('* a') && once.includes('* b'), once)
  // 默认 atx + '-'
  const [def] = roundTrip(sw(), '# Title\n\n- a\n')
  assert.ok(def.startsWith('# Title'), def)
})


test('Unicode 标点解析预处理：》块引用与弯引号标题', () => {
  assert.equal(preprocessUnicodePunctuation('》 引用内容\n'), '> 引用内容\n')
  assert.equal(preprocessUnicodePunctuation('  》引用内容'), '  > 引用内容')
  assert.equal(
    preprocessUnicodePunctuation('[链接](https://example.com ’标题’)'),
    "[链接](https://example.com '标题')",
  )
  assert.equal(preprocessUnicodePunctuation('[链接](https://example.com “标题”)'), "[链接](https://example.com '标题')")
  assert.equal(preprocessUnicodePunctuation('普通文字 ’未闭合'), '普通文字 ’未闭合')
  // 标题内含撇号时不能用单引号定界（CommonMark 解析失败会丢链接），改用双引号
  assert.equal(
    preprocessUnicodePunctuation('[a](https://example.com “don\'t”)'),
    '[a](https://example.com "don\'t")',
  )
  // 代码块、缩进代码块、行内代码里的符号原样保留，不能改写用户代码
  const fenced = "```\n》代码里的引用符号\n[a](x “t”)\n```\n"
  assert.equal(preprocessUnicodePunctuation(fenced), fenced)
  const indented = '    》缩进代码块\n'
  assert.equal(preprocessUnicodePunctuation(indented), indented)
  assert.equal(preprocessUnicodePunctuation('`[a](x “t”)`'), '`[a](x “t”)`')
  assert.equal(preprocessUnicodePunctuation('`》代码`\n》引用'), '`》代码`\n> 引用')
})

test('图片尺寸语法 ![](src =WxH) 解析前转 title，序列化后还原', () => {
  assert.equal(
    preprocessImageSizeSyntax('![alt](pics/a.png =300x200)'),
    '![alt](pics/a.png "=300x200")',
  )
  assert.equal(
    preprocessImageSizeSyntax('![alt](pics/a.png =300)'),
    '![alt](pics/a.png "=300")',
  )
  // 仅高度
  assert.equal(
    preprocessImageSizeSyntax('![alt](pics/a.png =x200)'),
    '![alt](pics/a.png "=x200")',
  )
  assert.equal(
    postprocessImageSizeSyntax('![alt](pics/a.png "=300x200")'),
    '![alt](pics/a.png =300x200)',
  )
  assert.equal(
    postprocessImageSizeSyntax('![alt](pics/a.png "=x200")'),
    '![alt](pics/a.png =x200)',
  )
  // 普通图片与普通 title 不受影响
  assert.equal(preprocessImageSizeSyntax('![alt](pics/a.png "title")'), '![alt](pics/a.png "title")')
  assert.equal(postprocessImageSizeSyntax('![alt](pics/a.png "title")'), '![alt](pics/a.png "title")')
  // 代码区（围栏/缩进/行内代码）原样保留，不得改写用户代码
  const fenced = '```\n![alt](pics/a.png =300x200)\n![b](x.png =x100)\n```\n'
  assert.equal(preprocessImageSizeSyntax(fenced), fenced)
  assert.equal(postprocessImageSizeSyntax('```\n![alt](pics/a.png "=300x200")\n```\n'), '```\n![alt](pics/a.png "=300x200")\n```\n')
  const indented = '    ![alt](pics/a.png =300x200)\n'
  assert.equal(preprocessImageSizeSyntax(indented), indented)
  assert.equal(postprocessImageSizeSyntax('    ![alt](pics/a.png "=300x200")\n'), '    ![alt](pics/a.png "=300x200")\n')
  const inline = '`![alt](pics/a.png =300x200)`'
  assert.equal(preprocessImageSizeSyntax(inline), inline)
  assert.equal(postprocessImageSizeSyntax('`![alt](pics/a.png "=300x200")`'), '`![alt](pics/a.png "=300x200")`')
  // 带括号的 URL 与含转义 ] 的 alt
  assert.equal(
    preprocessImageSizeSyntax('![a](https://example.com/Foo_(bar).png =300x200)'),
    '![a](https://example.com/Foo_(bar).png "=300x200")',
  )
  assert.equal(
    preprocessImageSizeSyntax('![a\\]b](pics/a.png =300)'),
    '![a\\]b](pics/a.png "=300")',
  )
  // 走真实 remark 管线：转 title 后解析为 image.title="=..."，序列化再后处理还原
  const proc = pipeline(sw())
  const tree = proc.runSync(proc.parse(preprocessImageSizeSyntax('![alt](pics/a.png =x200)'))) as unknown as {
    type: string
    children: { type: string; children?: { type: string; title?: string | null; url?: string }[] }[]
  }
  const image = tree.children[0].children?.[0]
  assert.equal(image?.type, 'image')
  assert.equal(image?.title, '=x200')
  const out = String(proc.stringify(tree as never)).trim()
  // 走 prerender 后处理前是 `![alt](pics/a.png "=x200")`
  assert.equal(postprocessImageSizeSyntax(out), '![alt](pics/a.png =x200)')
})

test('图片尺寸/Unicode 预处理：未闭合与转义反引号不会死循环', () => {
  assert.equal(preprocessImageSizeSyntax('a ` b'), 'a ` b')
  assert.equal(postprocessImageSizeSyntax('a `` b'), 'a `` b')
  assert.equal(preprocessImageSizeSyntax('a \\` b'), 'a \\` b')
  // 转义反引号不算代码分隔符：后面的尺寸语法仍要转换
  assert.equal(preprocessImageSizeSyntax('\\`![a](x.png =10)'), '\\`![a](x.png "=10")')
  // 成对行内代码仍原样跳过
  assert.equal(
    preprocessImageSizeSyntax('`![a](x.png =10)` ![b](y.png =20)'),
    '`![a](x.png =10)` ![b](y.png "=20")',
  )
  assert.equal(preprocessUnicodePunctuation('`》'), '`》')
})

test('Pandoc 额外参数：引号/转义与 Windows 路径反斜杠', () => {
  assert.deepEqual(parseShellArgs('--toc --pdf-engine=xelatex'), ['--toc', '--pdf-engine=xelatex'])
  assert.deepEqual(parseShellArgs('--reference-doc=C:\\docs\\tpl.docx'), [
    '--reference-doc=C:\\docs\\tpl.docx',
  ])
  assert.deepEqual(parseShellArgs('"--reference-doc=C:\\docs\\tpl.docx"'), [
    '--reference-doc=C:\\docs\\tpl.docx',
  ])
  assert.deepEqual(parseShellArgs("--meta title='My Doc'"), ['--meta', 'title=My Doc'])
  assert.deepEqual(parseShellArgs('--meta title="A \\"B\\" \\\\ C"'), ['--meta', 'title=A "B" \\ C'])
  assert.deepEqual(parseShellArgs('a\\ b "c d"'), ['a b', 'c d'])
})
