import { test } from 'node:test'
import assert from 'node:assert/strict'
import { pendingImageName, remapPendingImagePaths } from '../src/imagePaths.ts'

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


test('pendingImageName 识别 ./ 前缀和 %20 空格转义，拒绝非 assets 引用', () => {
  assert.equal(pendingImageName('assets/img%201.png'), 'img 1.png')
  assert.equal(pendingImageName('./assets/img 1.png'), 'img 1.png')
  assert.equal(pendingImageName('https://example.com/assets/img.png'), null)
  assert.equal(pendingImageName('assets/sub/img.png'), null)
  assert.equal(pendingImageName('assets/%E0%A4%A.png'), '%E0%A4%A.png')
})

test('remapPendingImagePaths 按完整转义匹配、只改 Markdown 目标地址且不误伤更长文件名', () => {
  const md = [
    '正文 assets/a.png 与 `assets/a.png`',
    '![x](assets/a.png.bak) ![y](https://host/assets/a.png) ![z](../assets/a.png)',
    '![ok](./assets/%E5%9B%BE.png) ![angle](<assets/img 1.png>)',
  ].join('\n')
  const out = remapPendingImagePaths(
    md,
    new Map([
      ['a.png', 'assets/a-2.png'],
      ['图.png', 'assets/图-2.png'],
      ['img 1.png', 'assets/img 1-2.png'],
    ]),
  )
  assert.equal(
    out,
    [
      '正文 assets/a.png 与 `assets/a.png`',
      '![x](assets/a.png.bak) ![y](https://host/assets/a.png) ![z](../assets/a.png)',
      '![ok](./assets/%E5%9B%BE-2.png) ![angle](<assets/img 1-2.png>)',
    ].join('\n'),
  )
})

test('remapPendingImagePaths 同时改写 %20 引用，且不会链式改写多个重名目标', () => {
  const md = '![a](./assets/img%201.png) ![b](assets/img%201.png) ![c](assets/a.png) ![d](assets/a-2.png)'
  const out = remapPendingImagePaths(
    md,
    new Map([
      ['img 1.png', 'assets/img 1-2.png'],
      ['a.png', 'assets/a-2.png'],
      ['a-2.png', 'assets/a-3.png'],
    ]),
  )
  assert.equal(
    out,
    '![a](./assets/img%201-2.png) ![b](assets/img%201-2.png) ![c](assets/a-2.png) ![d](assets/a-3.png)',
  )
})
