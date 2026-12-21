/**
 * 路径分隔符单测 —— 锁 AGENTS.md 6.5.1（2026-10-12 修）。按事故命名，别改名。
 *
 * 事故形状：Rust 的 `read_dir_tree` 用 `to_string_lossy()`，Windows 上返回的是 `\` 风格路径；
 * 而 `src/paths.ts` 的 `dirname()` 过去把结果统一成 `/` 风格。于是
 * 「dirname(树里某一项) === 目录本身」在 Windows 上**永远为假**，连带四个后果：
 *   ① 侧栏文件树顶层就是空的（childrenOf 一条都匹配不上）
 *   ② 展开子目录时 loadTree 的「先去掉旧的一层」失效，节点重复累加
 *   ③ 拖拽的「目录不能拖进自己/后代」守卫失效（手写 `startsWith(dragging + '/')`）
 *   ④ 重命名后 `pathRef` 变成 `/` 风格、树里还是 `\` 风格 → 同一个文件能开成两个标签
 * 所以这里一律按 Windows 的真实形状喂路径，防止再退回去。
 *
 * 跑法：npm test
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  basename,
  dirname,
  isSameOrInside,
  joinPath,
  relativePath,
  replacePathPrefix,
  resolveImagePath,
  samePath,
  sep,
} from '../src/paths.ts'

test('dirname 保持输入路径自己的分隔符风格（这是 6.5.1 的根因）', () => {
  assert.equal(dirname('C:\\Users\\me\\notes\\a.md'), 'C:\\Users\\me\\notes')
  assert.equal(dirname('C:\\Users\\me\\a.md'), 'C:\\Users\\me')
  assert.equal(dirname('/home/me/a.md'), '/home/me')
  assert.equal(dirname('/a.md'), '/')
})

test('盘符根与 Unix 根不能被压成空串或 "C:"', () => {
  assert.equal(dirname('C:\\a.md'), 'C:\\')
  assert.equal(dirname('/'), '/')
  // 相对路径没有根，父目录就是空串
  assert.equal(dirname('a.md'), '')
  assert.equal(dirname('sub/a.md'), 'sub')
})

test('basename 两种分隔符都认', () => {
  assert.equal(basename('C:\\a\\b.md'), 'b.md')
  assert.equal(basename('/a/b.md'), 'b.md')
})

test('joinPath 用 dir 自己的分隔符，不再手写 + "/"', () => {
  assert.equal(joinPath('C:\\a', 'b.md'), 'C:\\a\\b.md')
  assert.equal(joinPath('/a', 'b.md'), '/a/b.md')
  assert.equal(joinPath('C:\\a\\', 'b.md'), 'C:\\a\\b.md')
  assert.equal(joinPath('', 'b.md'), 'b.md')
})

test('samePath 跨分隔符风格、结尾斜杠与重复斜杠都算同一个位置', () => {
  assert.ok(samePath('C:\\a\\b.md', 'C:/a/b.md'))
  assert.ok(samePath('/a/b', '/a/b/'))
  assert.ok(samePath('/a//b', '/a/b'))
  assert.ok(samePath('C:\\a', 'C:\\a\\'))
  assert.ok(!samePath('C:\\a\\b.md', 'C:\\a\\c.md'))
  assert.ok(!samePath('/a/b', '/a/bc'))
  assert.ok(samePath('C:\\Users\\Me\\A.md', 'c:\\users\\me\\a.md'))
})

test('isSameOrInside 认后代，且不被"只是字符串前缀"骗到', () => {
  assert.ok(isSameOrInside('C:\\a\\sub\\x.md', 'C:\\a'))
  assert.ok(isSameOrInside('C:/a/sub', 'C:\\a\\sub')) // 自身
  assert.ok(isSameOrInside('/a/b', '/'))
  // 经典陷阱：/a 是 /ab 的字符串前缀，但不是父目录
  assert.ok(!isSameOrInside('/ab/x.md', '/a'))
  assert.ok(!isSameOrInside('/a/b.md', '/a/b/c'))
  assert.ok(!isSameOrInside('/a', '')) // 空前缀不能匹配一切
  assert.ok(isSameOrInside('C:\\Users\\Me\\Docs\\a.md', 'c:\\users\\me\\docs'))
  assert.ok(!isSameOrInside('C:\\Users\\Me\\Docs2\\a.md', 'c:\\users\\me\\docs'))
})

test('replacePathPrefix 同步文件夹重命名/移动后的后代路径', () => {
  assert.equal(
    replacePathPrefix('C:\\notes\\docs', 'C:\\notes\\docs', 'C:\\notes\\manuals'),
    'C:\\notes\\manuals',
  )
  assert.equal(
    replacePathPrefix('C:\\notes\\docs\\a.md', 'c:\\notes\\docs', 'C:\\notes\\manuals'),
    'C:\\notes\\manuals\\a.md',
  )
  assert.equal(
    replacePathPrefix('C:\\notes\\docs\\sub\\a.md', 'C:\\notes\\docs', 'D:\\new'),
    'D:\\new\\sub\\a.md',
  )
  assert.equal(replacePathPrefix('/a/b.md', '/a', '/c'), '/c/b.md')
  assert.equal(replacePathPrefix('/x/b.md', '/a', '/c'), '/x/b.md')
  assert.ok(!replacePathPrefix('/ab/b.md', '/a', '/c').startsWith('/c'))
})

test('回归①：Windows 形状的树 + 对话框给的目录，childrenOf 必须拿得到顶层条目', () => {
  // 这就是事故现场：folder 来自 openFolderDialog（原生 \），树里的 path 来自 read_dir_tree（原生 \）
  const folder = 'C:\\Users\\me\\notes'
  const tree = [
    { name: 'sub', path: folder + '\\sub', is_dir: true },
    { name: 'a.md', path: folder + '\\a.md', is_dir: false },
    { name: 'b.md', path: folder + '\\b.md', is_dir: false },
  ]
  const childrenOf = (parent: string) =>
    tree.filter((n) => !samePath(n.path, parent) && samePath(dirname(n.path), parent))
  // 目录也是树里的一项（Typora 的文件树就是这样）
  assert.deepEqual(
    childrenOf(folder).map((n) => n.name),
    ['sub', 'a.md', 'b.md'],
  )
  assert.deepEqual(childrenOf(folder + '\\sub').map((n) => n.name), [])
})

test('dirname 只在盘符根本身带尾分隔符，普通目录不带（多吐一个会污染拼接）', () => {
  assert.equal(dirname('C:\\a\\b.md'), 'C:\\a')
  assert.equal(dirname('C:\\a.md'), 'C:\\')
  assert.equal(dirname('/a/b.md'), '/a')
  assert.equal(dirname('/b.md'), '/')
})

test('回归②：loadTree 的"先去掉旧的一层"在 Windows 风格下要真的能去掉', () => {
  const dir = 'C:\\notes\\sub'
  const stale = [{ path: 'C:\\notes\\sub\\old.md' }]
  const fresh = [{ path: 'C:/notes/sub/old.md' }, { path: 'C:\\notes\\sub\\new.md' }]
  const merged = [...stale.filter((n) => !samePath(dirname(n.path), dir)), ...fresh]
  assert.equal(merged.length, 2)
})

test('回归③：拖拽守卫——目录不能拖进自己或自己的后代（跨分隔符）', () => {
  const dragging = 'C:\\notes\\sub'
  const isBlocked = (targetDir: string) =>
    samePath(targetDir, dragging) || isSameOrInside(targetDir, dragging)
  assert.ok(isBlocked('C:\\notes\\sub')) // 自己
  assert.ok(isBlocked('C:\\notes\\sub\\deeper')) // 后代
  assert.ok(isBlocked('C:/notes/sub/deeper/inner')) // 后代、另一种写法
  assert.ok(!isBlocked('C:\\notes')) // 父目录，合法
  assert.ok(!isBlocked('C:\\notes\\subtwo')) // 只是名字前缀相同的兄弟目录，合法
})

test('relativePath 仍然输出 POSIX 风格（markdown 里引用图片要用 /）', () => {
  assert.equal(relativePath('C:\\a', 'C:\\a\\img\\x.png'), 'img/x.png')
  assert.equal(relativePath('C:\\a\\b', 'C:\\a\\img\\x.png'), '../img/x.png')
  assert.equal(relativePath('/a/b', '/a/c/d.png'), '../c/d.png')
  assert.equal(relativePath('D:\\a', 'C:\\a\\x.png'), null) // 跨盘没有相对路径可言
})

test('sep 只在纯 Windows 写法时判 \\', () => {
  assert.equal(sep('C:\\a\\b'), '\\')
  assert.equal(sep('/a/b'), '/')
  assert.equal(sep('C:/a\\b'), '/') // 混合时按 POSIX 处理
})


test('回归：Windows UNC 网络路径保留开头双反斜杠', () => {
  assert.equal(dirname('\\\\server\\share\\docs\\a.md'), '\\\\server\\share\\docs')
  assert.equal(dirname('\\\\server\\share\\a.md'), '\\\\server\\share')
  assert.equal(joinPath('\\\\server\\share\\docs', 'b.md'), '\\\\server\\share\\docs\\b.md')
  assert.equal(relativePath('\\\\server\\share\\docs', '\\\\server\\share\\docs\\b.md'), 'b.md')
  assert.equal(relativePath('\\\\server\\share', '\\\\other\\share\\b.md'), null)
})

test('回归：Windows 路径相对比较不区分大小写', () => {
  assert.equal(relativePath('C:\\Users\\Me\\Docs', 'c:\\users\\me\\docs\\a.png'), 'a.png')
  assert.equal(relativePath('C:\\Users\\Me\\Docs', 'D:\\other\\a.png'), null)
  // Linux 仍然区分大小写
  assert.equal(relativePath('/a/Docs', '/a/docs/a.png'), '../docs/a.png')
})

test('图片路径解析：相对路径按文档目录拼接，远程/data 原样，无目录不硬拼', () => {
  assert.equal(resolveImagePath('assets/a.png', '/home/me/docs'), '/home/me/docs/assets/a.png')
  assert.equal(resolveImagePath('..\\pics\\a.png', 'C:\\docs'), 'C:\\docs\\..\\pics\\a.png')
  assert.equal(resolveImagePath('/abs/a.png', '/home/me/docs'), '/abs/a.png')
  assert.equal(resolveImagePath('C:\\abs\\a.png', '/home/me/docs'), 'C:\\abs\\a.png')
  assert.equal(resolveImagePath('https://example.com/a.png', '/home/me/docs'), null)
  assert.equal(resolveImagePath('data:image/png;base64,xx', null), null)
  assert.equal(resolveImagePath('assets/a.png', null), null)
})
