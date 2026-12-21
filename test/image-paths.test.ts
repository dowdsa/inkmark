import { test } from 'node:test'
import assert from 'node:assert/strict'
import { remapPendingImagePaths } from '../src/imagePaths.ts'

test('remapPendingImagePaths 按实际落盘文件名改写引用', () => {
  const md = '![a](assets/img-1.png) ![b](assets/img-1.png) ![c](assets/other.png)'
  const out = remapPendingImagePaths(
    md,
    new Map([
      ['img-1.png', 'assets/img-1-2.png'],
      ['other.png', 'assets/other.png'],
    ]),
  )
  assert.equal(out, '![a](assets/img-1-2.png) ![b](assets/img-1-2.png) ![c](assets/other.png)')
  assert.equal(remapPendingImagePaths(md, new Map()), md)
})
