/**
 * 语法提示规则单测（src/grammar.ts；所见即所得与源码模式共用同一套规则）。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findGrammarHints } from '../src/grammar.ts'

test('英文重复词命中并给出原因', () => {
  const hits = findGrammarHints('this is is a test')
  assert.equal(hits.length, 1)
  assert.equal(hits[0].reason, '重复词')
  assert.equal('this is is a test'.slice(hits[0].start, hits[0].end), 'is is')
})

test('中文标点连用与标点前空格命中', () => {
  const a = findGrammarHints('你好 ，世界')
  assert.ok(a.some((h) => h.reason === '标点前多余空格'))
  const b = findGrammarHints('你好， 。世界')
  assert.ok(b.some((h) => h.reason === '标点连用'))
})

test('正常文本不误报', () => {
  assert.deepEqual(findGrammarHints('normal text, no duplicates.'), [])
  assert.deepEqual(findGrammarHints('中文，正常。'), [])
})
