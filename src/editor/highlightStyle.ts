import { HighlightStyle } from '@codemirror/language'
import { tags as t } from '@lezer/highlight'

/**
 * 代码块与源码模式的语法高亮：颜色全部走主题变量，浅色/深色切换时自动跟随，
 * 不再使用 CodeMirror 自带的浅色默认高亮（深色主题下会看不清）。
 */
export const inkmarkHighlightStyle = HighlightStyle.define([
  {
    tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.operatorKeyword],
    color: 'var(--code-keyword)',
  },
  {
    tag: [t.string, t.special(t.string), t.regexp, t.escape],
    color: 'var(--code-string)',
  },
  {
    tag: [t.number, t.bool, t.null, t.atom],
    color: 'var(--code-number)',
  },
  {
    tag: [t.comment, t.lineComment, t.blockComment, t.docComment],
    color: 'var(--code-comment)',
    fontStyle: 'italic',
  },
  {
    tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName],
    color: 'var(--code-function)',
  },
  {
    tag: [t.typeName, t.className, t.namespace],
    color: 'var(--code-type)',
  },
  {
    tag: [t.propertyName, t.attributeName, t.labelName],
    color: 'var(--code-property)',
  },
  {
    tag: [t.tagName, t.meta, t.angleBracket],
    color: 'var(--code-tag)',
  },
  {
    tag: [t.variableName, t.name, t.definition(t.variableName)],
    color: 'var(--code-fg)',
  },
  {
    tag: [t.operator, t.punctuation, t.bracket, t.squareBracket, t.paren],
    color: 'var(--code-punctuation)',
  },
  { tag: t.heading, color: 'var(--code-keyword)', fontWeight: '600' },
  { tag: [t.url, t.link], color: 'var(--code-string)', textDecoration: 'underline' },
  { tag: t.invalid, color: 'var(--code-invalid)' },
])
