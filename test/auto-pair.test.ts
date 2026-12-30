import test from 'node:test'
import assert from 'node:assert/strict'
import { autoPairAction } from '../src/editor/autoPair.ts'

test('自动配对：左括号/引号插入成对并把光标放进中间', () => {
  assert.deepEqual(autoPairAction('(', ''), { insert: '()', cursorOffset: 1 })
  assert.deepEqual(autoPairAction('"', 'a'), { insert: '""', cursorOffset: 1 })
  assert.deepEqual(autoPairAction('[', ''), { insert: '[]', cursorOffset: 1 })
})

test('自动配对：右符号紧邻已插入的闭合符号时跳过', () => {
  assert.deepEqual(autoPairAction(')', ')'), { insert: '', cursorOffset: 1 })
  assert.deepEqual(autoPairAction('"', '"'), { insert: '', cursorOffset: 1 })
  assert.deepEqual(autoPairAction(')', 'a'), null)
  assert.deepEqual(autoPairAction('a', ''), null)
})
