export interface Heading {
  level: number
  text: string
  /** 1-based 行号，供源码模式定位用 */
  line: number
}

interface Fence {
  char: string
  len: number
}

function fenceMarker(line: string): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
  if (!match) {
    return null
  }
  // 反引号围栏的 info string 不允许含反引号，否则 ```foo``` 行内代码会被误判为开围栏
  if (match[1][0] === '`' && match[2].includes('`')) {
    return null
  }
  return { char: match[1][0], len: match[1].length }
}

// 闭合围栏只能由围栏字符加可选空白构成，不能带 info string
function fenceCloser(line: string): Fence | null {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line)
  if (!match) {
    return null
  }
  return { char: match[1][0], len: match[1].length }
}

function parseAtx(line: string): { level: number; text: string } | null {
  const match = /^ {0,3}(#{1,6})(?:[ \t]+(.*?))?[ \t]*$/.exec(line)
  if (!match) {
    return null
  }
  const text = (match[2] ?? '').replace(/[ \t]+#+[ \t]*$/, '').trim()
  return { level: match[1].length, text }
}

function canStartSetext(line: string): boolean {
  if (!line.trim()) {
    return false
  }
  return !/^ {0,3}(?:>|[-+*][ \t]|\d+[.)][ \t]|#{1,6}[ \t]|`{3,}|~{3,})/.test(line)
}

function setextLevel(line: string, nextLine: string): 1 | 2 | null {
  if (!canStartSetext(line)) {
    return null
  }
  const underline = /^ {0,3}(=+|-+)[ \t]*$/.exec(nextLine)
  if (!underline) {
    return null
  }
  return underline[1][0] === '=' ? 1 : 2
}

/** 从 markdown 源文本提取标题（跳过代码围栏；支持 ATX、setext 与最多 3 个前导空格） */
export function parseHeadings(markdown: string): Heading[] {
  const headings: Heading[] = []
  const lines = markdown.split('\n')
  let start = 0
  // YAML front matter：开头 --- 到闭合行（--- 或 ...），整块跳过；否则 tags: [...] 会被
  // 下一条 --- 当成 setext 标题塞进大纲
  if (/^---[ \t]*$/.test(lines[0] ?? '')) {
    for (let i = 1; i < lines.length; i += 1) {
      if (/^(?:---|\.\.\.)[ \t]*$/.test(lines[i])) {
        start = i + 1
        break
      }
    }
  }
  let fence: Fence | null = null
  for (let i = start; i < lines.length; i += 1) {
    const line = lines[i]
    if (fence) {
      const closer = fenceCloser(line)
      if (closer && closer.char === fence.char && closer.len >= fence.len) {
        fence = null
      }
      continue
    }
    const marker = fenceMarker(line)
    if (marker) {
      fence = marker
      continue
    }
    const atx = parseAtx(line)
    if (atx) {
      headings.push({ ...atx, line: i + 1 })
      continue
    }
    if (i + 1 >= lines.length) {
      continue
    }
    const level = setextLevel(line, lines[i + 1])
    if (level) {
      headings.push({ level, text: line.trim(), line: i + 1 })
      i += 1
    }
  }
  return headings
}
