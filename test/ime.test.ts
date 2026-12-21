import { test } from 'node:test'
import assert from 'node:assert/strict'
import { isImeComposing } from '../src/ime.ts'

test('isImeComposing 识别中文输入法组合中的回车', () => {
  assert.equal(isImeComposing({ keyCode: 229 }), true)
  assert.equal(isImeComposing({ nativeEvent: { isComposing: true } }), true)
  assert.equal(isImeComposing({ isComposing: true }), true)
  assert.equal(isImeComposing({ keyCode: 13, nativeEvent: { isComposing: false } }), false)
})
