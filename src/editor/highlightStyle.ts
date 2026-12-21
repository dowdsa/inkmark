import { HighlightStyle } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

/**
 * 代码块与源码模式的语法高亮：颜色全部走主题变量，浅色/深色切换时自动跟随，
 * 不再使用 CodeMirror 自带的浅色默认高亮（深色主题下会看不清）。
 */
export const inkmarkHighlightStyle = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword],
    color: 'var(--code-keyword, #8a3fb5)',
  },
  {
    tag: [t.string, t.special(t.string), t.regexp, t.escape],
    color: 'var(--code-string, #2f7d4f)',
  },
  {
    tag: [t.number, t.bool, t.null, t.atom],
    color: 'var(--code-number, #b45a1b)',
  },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: 'var(--code-comment, #7c8594)',
    fontStyle: 'italic',
  },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName],
    color: 'var(--code-function, #2f6bc4)',
  },
  {
    tag: [t.typeName, t.className, t.namespace],
    color: 'var(--code-type, #1d7a8a)',
  },
  {
    tag: [t.propertyName, t.attributeName, t.labelName],
    color: 'var(--code-property, #446c9e)',
  },
  {
    tag: [t.tagName, t.meta, t.angleBracket],
    color: 'var(--code-tag, #b03a48)',
  },
  {
    tag: [t.variableName, t.name, t.definition(t.variableName)],
    color: 'var(--code-fg, #252a32)',
  },
  {
    tag: [t.operator, t.punctuation, t.bracket, t.squareBracket, t.paren],
    color: 'var(--code-punctuation, #6b7280)',
  },
  { tag: t.heading, color: 'var(--code-keyword, #8a3fb5)', fontWeight: '600' },
  { tag: [t.url, t.link], color: 'var(--code-string, #2f7d4f)', textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--code-invalid, #c0392b)' },
])
