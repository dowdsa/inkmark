import test from 'node:test'
import assert from 'node:assert/strict'
import { observeLazyBlock } from '../src/editor/lazyRender.ts'

test('懒渲染观察器：无 IntersectionObserver 时立即回调可见', () => {
  const prev = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
  delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
  try {
    let seen = false
    const stop = observeLazyBlock({} as Element, (v) => { seen = v })
    assert.equal(seen, true)
    stop()
  } finally {
    if (prev !== undefined) (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = prev
  }
})

test('懒渲染观察器：进入视口触发可见回调，停止后不再触发', () => {
  const prev = (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
  const observed: Element[] = []
  const reportRef: { fn: ((entries: { target: Element; isIntersecting: boolean }[]) => void) | null } = { fn: null }
  class FakeIO {
    constructor(cb: (entries: { target: Element; isIntersecting: boolean }[]) => void) { reportRef.fn = cb }
    observe(el: Element) { observed.push(el) }
    unobserve(el: Element) { const i = observed.indexOf(el); if (i >= 0) observed.splice(i, 1) }
    disconnect() {}
  }
  ;(globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = FakeIO
  try {
    const el = {} as Element
    const calls: boolean[] = []
    const stop = observeLazyBlock(el, (v) => calls.push(v))
    assert.equal(observed.length, 1)
    if (reportRef.fn) (reportRef.fn as (entries: { target: Element; isIntersecting: boolean }[]) => void)([{ target: el, isIntersecting: false }])
    if (reportRef.fn) (reportRef.fn as (entries: { target: Element; isIntersecting: boolean }[]) => void)([{ target: el, isIntersecting: true }])
    assert.deepEqual(calls, [false, true])
    stop()
    assert.equal(observed.length, 0)
  } finally {
    if (prev === undefined) delete (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver
    else (globalThis as { IntersectionObserver?: unknown }).IntersectionObserver = prev
  }
})
