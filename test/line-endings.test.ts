import test from 'node:test'
import assert from 'node:assert/strict'
import { applyLineEnding, detectLineEnding, normalizeLineEndings } from '../src/lineEndings.ts'

test('检测 CRLF / LF 行尾', () => {
  assert.equal(detectLineEnding('a\r\nb\r\n'), 'crlf')
  assert.equal(detectLineEnding('a\nb\n'), 'lf')
  assert.equal(detectLineEnding('single line'), 'lf')
})

test('读取归一化为 LF，写回按选择转换', () => {
  const raw = '# 标题\r\n\r\n正文\r\n'
  const body = normalizeLineEndings(raw)
  assert.equal(body, '# 标题\n\n正文\n')
  assert.equal(applyLineEnding(body, 'crlf'), raw)
  assert.equal(applyLineEnding(body, 'lf'), body)
  // 转换函数本身幂等：输入已是 CRLF 再转 CRLF 不会叠出 \r\r\n，转 LF 也会真的换掉 CRLF
  assert.equal(applyLineEnding(raw, 'crlf'), raw)
  assert.equal(applyLineEnding(raw, 'lf'), body)
})
