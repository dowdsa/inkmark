/**
 * 查找/替换公共规则单测：两种模式共用 src/search.ts 的匹配与替换展开。
 * 锁住：正则 Unicode 标志、全字边界（含中文）、捕获组（$1/$&/$$）展开、非法正则返回空。
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { expandReplacement, findMatchesInText, searchRegex, type SearchOpts } from '../src/search.ts'

const opts = (patch: Partial<SearchOpts> = {}): SearchOpts => ({
  query: '',
  caseSensitive: false,
  wholeWord: false,
  regex: false,
  ...patch,
})

test('searchRegex 正则带 Unicode 标志，与 CodeMirror 正则语义一致', () => {
  const re = searchRegex(opts({ query: '\\p{Script=Han}+', regex: true }))
  assert.ok(re)
  assert.match(re.flags, /u/)
  assert.match(re.flags, /g/)
  const found = findMatchesInText('abc 中文 def', opts({ query: '\\p{Script=Han}+', regex: true }))
  assert.deepEqual(found.map((m) => [m.start, m.end, m.raw]), [[4, 6, '中文']])
})

test('非法正则返回 null，不抛异常', () => {
  assert.equal(searchRegex(opts({ query: '(', regex: true })), null)
})

test('全字匹配按 Unicode 词字符判定（中文算词字符，与 CodeMirror charCategorizer 对齐）', () => {
  assert.deepEqual(
    findMatchesInText('abc xabc abc', opts({ query: 'abc', wholeWord: true })).map((m) => m.start),
    [0, 9],
  )
  // 单字符查询在中文两侧不命中
  assert.equal(findMatchesInText('中a中', opts({ query: 'a', wholeWord: true })).length, 0)
  assert.deepEqual(
    findMatchesInText('中a中', opts({ query: 'a', wholeWord: true, regex: true })).map((m) => m.start),
    [],
  )
})

test('正则匹配携带捕获组与原始文本', () => {
  const m = findMatchesInText('one two three', opts({ query: '(\\w+) (\\w+)', regex: true }))[0]
  assert.equal(m.raw, 'one two')
  assert.deepEqual(m.groups, ['one', 'two'])
})

test('expandReplacement：正则支持 $1/$2/$&/$$ 与最长组号，非正则原样保留', () => {
  const m = findMatchesInText('one two', opts({ query: '(\\w+) (\\w+)', regex: true }))[0]
  assert.equal(expandReplacement('$2-$1', m, true), 'two-one')
  assert.equal(expandReplacement('[$&]', m, true), '[one two]')
  assert.equal(expandReplacement('$$1', m, true), '$1')
  assert.equal(expandReplacement('$12', m, true), 'one2')
  assert.equal(expandReplacement('$9', m, true), '$9')
  assert.equal(expandReplacement('$1', m, false), '$1')
})

test('区分大小写与正则忽略大小写', () => {
  assert.equal(findMatchesInText('Foo foo', opts({ query: 'foo', caseSensitive: true })).length, 1)
  assert.equal(findMatchesInText('Foo foo', opts({ query: 'foo', caseSensitive: false })).length, 2)
  assert.equal(
    findMatchesInText('ABC abc', opts({ query: 'abc', regex: true, caseSensitive: false })).length,
    2,
  )
})
