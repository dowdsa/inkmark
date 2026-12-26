import { test } from 'node:test'
import assert from 'node:assert/strict'
import { parseHeadings } from '../src/headings.ts'

test('parseHeadings 支持 ATX、前导空格、setext 与围栏跳过', () => {
  const md = [
    '  # 一级',
    '',
    'Setext 标题',
    '===========',
    '',
    '## 二级 ##',
    '',
    '子标题',
    '---',
    '',
    '```md',
    '# 围栏里的不是标题',
    '~~~',
    '# 仍在围栏里',
    '```',
    '',
    '   ### 三级',
  ].join('\n')
  const headings = parseHeadings(md)
  assert.deepEqual(
    headings.map((h) => [h.level, h.text, h.line]),
    [
      [1, '一级', 1],
      [1, 'Setext 标题', 3],
      [2, '二级', 6],
      [2, '子标题', 8],
      [3, '三级', 17],
    ],
  )
})


test('parseHeadings 不把带 info string 的围栏当闭合，也不把行内反引号当开围栏', () => {
  const md = [
    '```js',
    '# 代码里的假标题',
    '```not-closed',
    '# 还在代码里',
    '```',
    '',
    '```npm i```',
    '# 真标题',
  ].join('\n')
  assert.deepEqual(
    parseHeadings(md).map((h) => [h.level, h.text, h.line]),
    [[1, '真标题', 8]],
  )
})

test('parseHeadings 跳过 YAML front matter（不把 tags 行当成 setext 标题）', () => {
  const md = ['---', 'title: 第五章 公共支出理论', 'tags: [自考, 公共经济学]', '---', '', '# 第五章 公共支出理论', '', '## 一、公共支出'].join('\n')
  assert.deepEqual(
    parseHeadings(md).map((h) => [h.level, h.text, h.line]),
    [
      [1, '第五章 公共支出理论', 6],
      [2, '一、公共支出', 8],
    ],
  )
})
