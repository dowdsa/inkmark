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
