import test from 'node:test'
import assert from 'node:assert/strict'
import { applySmartPunctuationToText } from '../src/smartPunctuation.ts'

test('智能标点导出转换：破折号与成对引号', () => {
  const state = { lastChar: '' }
  const out = applySmartPunctuationToText('他说 "你好" -- 然后走了 --- 完', { quotes: true, dashes: true }, state)
  assert.equal(out, '他说 “你好” – 然后走了 — 完')
})

test('智能标点导出转换：关闭开关不改文本', () => {
  const state = { lastChar: '' }
  assert.equal(
    applySmartPunctuationToText('a -- "b"', { quotes: false, dashes: false }, state),
    'a -- "b"',
  )
})
