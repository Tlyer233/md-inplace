import MarkdownIt from 'markdown-it'
import displayGrammar from '../syntaxes/display.tmLanguage.json'
export const inlineScope = 'markup.math.inline.md-inplace-tall'
// Keep the grammar's TeX command boundaries in sync with the renderer.
// A digit or underscore ends a command, as in \frac12 or \sum_i.
const inlineRows = displayGrammar.patterns
  .filter((p) => p.name === inlineScope)
  .map((p) => new RegExp(p.match))
export function hasTallInlineMath(line: string) {
  return inlineRows.some((test) => test.test(line))
}
const proseTokens = new Set([
  'text',
  'inline_tex',
  'strong_open',
  'strong_close',
  'em_open',
  'em_close',
])
type Token = ReturnType<typeof md.parse>[number]
export interface Span {
  first: number
  last: number
  from?: number
  to?: number
}
export interface Piece {
  text: string
  style: 'text' | 'code' | 'bold' | 'em' | 'math' | 'break'
  source?: string
}
export interface Cell {
  parts: Piece[]
  align: 'left' | 'center' | 'right'
}
export type Block = Span &
  (
    | { kind: 'table'; rows: Cell[][]; alignPrefix: string }
    | { kind: 'math'; tex: string; display: boolean }
    | { kind: 'mathLine'; parts: Piece[] }
    | { kind: 'heading'; level: number; parts: Piece[] }
    | { kind: 'rule' }
    | { kind: 'code'; language?: string; opening?: number; closing?: number }
    | { kind: 'inlineCode'; from: number; to: number; ticks: number }
  )
export interface Selection {
  start: { line: number; character: number }
  end: { line: number; character: number }
}

// All coordinates use VS Code's zero-based UTF-16 document positions.
export function active(block: Span, selections: readonly Selection[]) {
  return selections.some(({ start, end }) => {
    if (start.line > block.last || end.line < block.first) return false
    if (start.line < block.first && end.line === block.first && end.character === 0) return false
    if (block.from === undefined || block.to === undefined) return true
    return (
      (start.line < block.first || start.character <= block.to) &&
      (end.line > block.last || end.character >= block.from)
    )
  })
}
const md = new MarkdownIt({ html: false, linkify: false, typographer: false })

const tableRules = new MarkdownIt('zero').block.ruler
tableRules.enableOnly(['table'])
const [startsTable] = tableRules.getRules('')
// Raw marker text keeps tab stops and multi-digit numbering intact.
const markers = /^[ \t]*(?:>[ \t]*|(?:\d{1,9}[.)]|[-+*])(?:[ \t]+|$))+/
export const quotePrefix = /^[ \t>]*>[ \t]*/

// A flush-left header can be mistaken for a lazy continuation of a list
// or quote. Probe at the header's own indent so the container can end there.
// The real table rule still checks the header and delimiter, and owns all
// source positions. No blank lines are inserted.
md.block.ruler.before(
  'table',
  'container_table_boundary',
  (s, line, end, silent) => {
    if (!silent || s.sCount[line] < 0) return false
    const leavesList =
      s.parentType === 'paragraph' && s.listIndent >= 0 && s.sCount[line] < s.blkIndent
    if (!leavesList && s.parentType !== 'blockquote') return false
    const probe = Object.create(s) as typeof s
    probe.blkIndent = s.sCount[line]
    return startsTable(probe, line, end, true)
  },
  { alt: ['paragraph', 'blockquote'] },
)

// Stop markdown-it's table reader before it pads plain paragraphs with empty cells.
md.block.ruler.before(
  'table',
  'compact_table_end',
  (s, line, end, silent) => {
    if (!silent || s.parentType !== 'table') return false
    const row = s.src.slice(s.bMarks[line] + s.tShift[line], s.eMarks[line])
    if (!/(?<!\\)\|/.test(row) || startsTable(s, line, end, true)) return true
    if (row.startsWith('|') || /(?<!\\)\|\s*$/.test(row)) return false
    // A vertical bar within inline code or math is not a column separator.
    const inline = md.parseInline(row, {})[0].children ?? []
    let from = 0
    for (const token of inline) {
      if (!token.meta || !['inline_tex', 'code_inline'].includes(token.type)) continue
      const span = token.meta as { from: number; to: number }
      if (/(?<!\\)\|/.test(row.slice(from, span.from))) return false
      from = span.to
    }
    return !/(?<!\\)\|/.test(row.slice(from))
  },
  { alt: ['blockquote'] },
)

// Preserve source offsets while letting markdown-it handle escaped and
// variable-length backtick runs, including literal backticks inside code.
const codeRules = new MarkdownIt('zero').inline.ruler
codeRules.enableOnly(['backticks'])
const [backticks] = codeRules.getRules('')
md.inline.ruler.at('backticks', (s, silent) => {
  const from = s.pos,
    before = s.tokens.length
  const matched = backticks(s, silent)
  const token = s.tokens[s.tokens.length - 1]
  if (!silent && matched && s.tokens.length > before && token.type === 'code_inline')
    token.meta = { from, to: s.pos }
  return matched
})
md.block.ruler.before(
  'fence',
  'html_rule',
  (s, start, _end, silent) => {
    if (s.blkIndent || s.sCount[start] >= 4) return false
    const text = s.src.slice(s.bMarks[start] + s.tShift[start], s.eMarks[start])
    if (!/^<hr[ \t]*\/?>[ \t]*$/i.test(text)) return false
    if (!silent) {
      s.push('hr', 'hr', 0).map = [start, start + 1]
      s.line = start + 1
    }
    return true
  },
  { alt: ['paragraph'] },
)
const bareBreak = /<br[ \t]*\/?>/iy
md.inline.ruler.before('html_inline', 'bare_break', (s, silent) => {
  if (s.src[s.pos] !== '<') return false
  bareBreak.lastIndex = s.pos
  if (!bareBreak.test(s.src) || bareBreak.lastIndex > s.posMax) return false
  if (!silent) s.push('hardbreak', 'br', 0)
  s.pos = bareBreak.lastIndex
  return true
})
function escaped(s: string, i: number) {
  let count = 0
  while (i > 0 && s[--i] === '\\') count++
  return count % 2 === 1
}

md.inline.ruler.before('escape', 'inline_tex', (s, silent) => {
  const p = s.pos,
    src = s.src
  const paren = src.startsWith('\\(', p)
  const bracket = src.startsWith('\\[', p)
  if (!paren && !bracket && (src[p] !== '$' || src[p - 1] === '$')) return false
  if (escaped(src, p)) return false
  const finish = paren ? '\\)' : bracket ? '\\]' : src[p + 1] === '$' ? '$$' : '$',
    len = finish.length
  if (finish === '$' && /\s/.test(src[p + 1] || '')) return false
  for (let i = p + len; i + len <= s.posMax && i - p < 4096; i++) {
    if (src[i] === '\n') return false
    if (!src.startsWith(finish, i) || escaped(src, i)) continue
    if (finish === '$' && (/\s/.test(src[i - 1]) || /[\d$]/.test(src[i + 1] || ''))) return false
    const text = src.slice(p + len, i).trim()
    if (!text) return false
    if (!silent) {
      const token = s.push('inline_tex', '', 0)
      token.meta = { from: p, to: i + len }
      token.content = text
      token.markup = src.slice(p, i + len)
    }
    s.pos = i + len
    return true
  }
  return false
})

md.block.ruler.before(
  'fence',
  'display_tex',
  (s, start, end, silent) => {
    if (s.blkIndent || s.sCount[start] >= 4) return false
    const left = s.bMarks[start] + s.tShift[start]
    const open = s.src.slice(left, left + 2)
    if (open !== '$$' && open !== '\\[') return false
    const close = open === '$$' ? '$$' : '\\]'
    const limit = Math.min(s.eMarks[end - 1], left + 4100)
    for (let i = left + 2; i + 2 <= limit; i++) {
      if (!s.src.startsWith(close, i) || escaped(s.src, i)) continue
      let last = start
      while (last < end && s.eMarks[last] < i + 2) last++
      const tex = s.src.slice(left + 2, i).trim()
      if (!tex || last === end || s.src.slice(i + 2, s.eMarks[last]).trim()) return false
      if (silent) return true
      const t = s.push('display_tex', '', 0)
      t.content = tex
      t.map = [start, last + 1]
      s.line = last + 1
      return true
    }
    return false
  },
  { alt: ['paragraph'] },
)

function parts(t: Token): Piece[] {
  const result: Piece[] = []
  let strong = 0,
    em = 0
  for (const c of t.children ?? []) {
    if (c.type === 'strong_open') strong++
    else if (c.type === 'strong_close') strong--
    else if (c.type === 'em_open') em++
    else if (c.type === 'em_close') em--
    else if (c.type === 'inline_tex')
      result.push({ style: 'math', text: c.content, source: c.markup })
    else if (c.type === 'code_inline') result.push({ style: 'code', text: c.content })
    else if (c.type === 'hardbreak' || c.type === 'softbreak')
      result.push({ style: 'break', text: ' ↵ ' })
    else if (c.type === 'image') result.push({ style: 'text', text: c.content || 'image' })
    else if (c.content)
      result.push({ style: strong ? 'bold' : em ? 'em' : 'text', text: c.content })
  }
  return result
}
function table(
  tokens: Token[],
  start: number,
  lines: string[],
  first: number,
  last: number,
): Cell[][] | undefined {
  const rows: Cell[][] = []
  for (let j = start + 1; j < tokens.length && tokens[j].type !== 'table_close'; j++) {
    const t = tokens[j]
    if (t.type === 'tr_open') rows.push([])
    if (t.type !== 'inline') continue
    const style = String(tokens[j - 1].attrGet('style') ?? '')
    rows[rows.length - 1].push({
      parts: parts(t),
      align: style.endsWith('right') ? 'right' : style.endsWith('center') ? 'center' : 'left',
    })
  }
  if (rows.length !== last - first || !rows[0]?.length || rows[0].length > 32) return
  // markdown-it discards surplus cells. Never hide user content in a ragged row.
  for (let i = first; i <= last; i++) {
    const line = lines[i].replace(quotePrefix, '').trim()
    const pipes = line.match(/(?<!\\)\|/g)?.length ?? 0
    if (pipes + 1 - Number(line.startsWith('|')) - Number(line.endsWith('|')) > rows[0].length)
      return
  }
  return rows
}

export function parseDocument(source: string): Block[] {
  const lines = source.split(/\r\n?|\n/)
  const tokens = md.parse(source, {})
  const blocks: Block[] = []
  let front = -1
  if (lines[0]?.trim() === '---') {
    const end = lines.findIndex((line, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(line))
    const first = lines.slice(1, end).find((l) => l.trim() && !l.trim().startsWith('#'))
    if (end > 0 && first && /^[^|:]+:\s*/.test(first)) front = end
  }
  let lastItem = -1
  let prefix = ''
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (!t.map || t.map[0] <= front) continue
    const first = t.map[0],
      last = t.map[1] - 1
    // Check actual item starts as well as the last line of prose: later
    // numbers can be lazy continuations and a quote can span many lines.
    if (
      t.type === 'list_item_open' ||
      (t.type === 'inline' && ['paragraph_open', 'heading_open'].includes(tokens[i - 1]?.type))
    ) {
      const row = t.type === 'list_item_open' ? first : last
      const marker = markers.exec(lines[row])
      if (marker && (lines[row].slice(marker[0].length).trim() || t.type === 'list_item_open')) {
        lastItem = row
        prefix = marker[0]
      }
    }
    if (t.type === 'table_open' && lastItem !== first) {
      const rows = table(tokens, i, lines, first, last)
      if (rows)
        blocks.push({
          kind: 'table',
          first,
          last,
          rows,
          alignPrefix:
            lastItem >= 0 && lastItem === first - 1
              ? prefix
              : (quotePrefix.exec(lines[first])?.[0] ?? ''),
        })
    } else if (t.type === 'display_tex' && !t.level) {
      blocks.push({ kind: 'math', display: true, first, last, tex: t.content })
    } else if (t.type === 'fence') {
      const opening = lines[first].indexOf(t.markup)
      const closing = lines[last].indexOf(t.markup)
      // Keep an unfinished block visible. A shorter run or a different
      // marker in the final line is still part of the code.
      if (last <= first || opening < 0 || closing < 0) continue
      const end = lines[last].slice(closing).trimEnd()
      if (!Array.from(end).every((ch) => ch === t.markup[0])) continue
      if (!/^[\s>]*$/.test(lines[last].slice(0, closing))) continue
      blocks.push({ kind: 'code', first, last, opening, closing, language: t.info.trim() })
    } else if (t.type === 'code_block') {
      blocks.push({ kind: 'code', first, last })
    } else if (t.type === 'hr' && !t.level) {
      blocks.push({ kind: 'rule', first, last })
    } else if (
      t.type === 'heading_open' &&
      !t.level &&
      first === last &&
      t.markup.startsWith('#')
    ) {
      blocks.push({
        kind: 'heading',
        first,
        last,
        level: t.markup.length,
        parts: parts(tokens[++i]),
      })
    } else if (
      t.type === 'inline' &&
      (tokens[i - 1]?.type === 'paragraph_open' ||
        (tokens[i - 1]?.type === 'heading_open' && ['-', '='].includes(tokens[i - 1].markup)))
    ) {
      // A Setext underline can absorb several lines of paragraph tokens.
      // Its inline token still maps exactly to the original content lines.
      for (let row = first; row <= last; row++) {
        const line = lines[row]
        if (
          !line.includes('$') &&
          !line.includes('\\(') &&
          !line.includes('\\[') &&
          !line.includes('`')
        )
          continue
        const inline = md.parseInline(line, {})[0]
        const children = inline.children ?? []
        // Draw one shared baseline for tall formulas and accompanying text.
        // Keep links and inline code independently editable.
        if (
          children.every((c) => proseTokens.has(c.type)) &&
          children.some((c) => c.type === 'inline_tex' && c.markup !== line.trim()) &&
          hasTallInlineMath(line)
        ) {
          if (children.some((c) => c.type === 'strong_open' || c.type === 'em_open')) {
            blocks.push({ kind: 'mathLine', first: row, last: row, parts: parts(inline) })
            continue
          }
          const pieces: Piece[] = []
          let pos = 0
          for (const c of children) {
            if (c.type !== 'inline_tex') continue
            const { from, to } = c.meta as { from: number; to: number }
            if (from > pos) pieces.push({ style: 'text', text: line.slice(pos, from) })
            pieces.push({ style: 'math', text: c.content, source: c.markup })
            pos = to
          }
          if (pos < line.length) pieces.push({ style: 'text', text: line.slice(pos) })
          blocks.push({ kind: 'mathLine', first: row, last: row, parts: pieces })
          continue
        }
        for (const c of children) {
          if ((c.type !== 'inline_tex' && c.type !== 'code_inline') || !c.meta) continue
          const { from, to } = c.meta as { from: number; to: number }
          if (c.type === 'code_inline') {
            if (line.startsWith(c.markup, from) && line.startsWith(c.markup, to - c.markup.length))
              blocks.push({
                kind: 'inlineCode',
                first: row,
                last: row,
                from,
                to,
                ticks: c.markup.length,
              })
          } else if (line.slice(from, to) === c.markup) {
            const display = line.trim() === c.markup
            blocks.push({
              kind: 'math',
              first: row,
              last: row,
              tex: c.content,
              display,
              ...(display ? {} : { from, to }),
            })
          }
        }
      }
    }
  }
  return blocks
}
