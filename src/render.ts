import { typeset } from './formula'
import { hasTallInlineMath, quotePrefix, type Block, type Cell, type Piece } from './markdown'
import grammar from '../syntaxes/table.tmLanguage.json'
import displayGrammar from '../syntaxes/display.tmLanguage.json'

// Use the very same rule as the TextMate injection. A mismatch would make
// one SVG span only half a row (or twice its width) when the editor zooms.
export const tallCellScope = grammar.patterns[0].name
export const displayScope = displayGrammar.patterns[0].name
const displayRows = displayGrammar.patterns
  .filter((rule) => rule.name === displayScope)
  .map((rule) => new RegExp(rule.match))
const tallRow = new RegExp(grammar.patterns[0].match)

export interface Options {
  size: number
  height: number
  dark: boolean
  tables: boolean
  math: boolean
  rules: boolean
  headings: boolean
  code: boolean
  tallCells: boolean
  tallDisplay: boolean
  tallInline: boolean
  tabSize?: number
}
export interface Tile {
  // The range follows the source text, even if the drawing is narrower.
  line: number
  from: number
  to: number
  svg: string
  width: number
  height: number
  inline: boolean
  indent?: number
  alternate?: string
}
const palettes = {
  dark: {
    base: '#23232d',
    head: '#343341',
    grid: '#545463',
    ink: '#e1e1eb',
    muted: '#aaaab9',
    accent: '#f3d58b',
    code: '#9bd6cb',
    chip: '#303843',
    title: '#bbd9f0',
  },
  light: {
    base: '#fafafd',
    head: '#eaeef4',
    grid: '#c4cad4',
    ink: '#202331',
    muted: '#696c79',
    accent: '#9b5f00',
    code: '#00695b',
    chip: '#e4eef0',
    title: '#204c70',
  },
}
const escape = (s: string) =>
  s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
export function columns(s: string, tabSize = 4) {
  let width = 0
  for (const ch of s) {
    if (/[\p{Mark}\u200d]/u.test(ch)) continue
    width +=
      ch === '\t'
        ? tabSize - (width % tabSize)
        : /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3ffff}]/u.test(
              ch,
            )
          ? 2
          : 1
  }
  return width
}

// Mouse-wheel font zoom changes the live editor row height without changing
// editor.fontSize or editor.lineHeight. Size both the image and its overlap
// from the current row's CSS line height, including in split editors.
export function attachmentSize(
  tile: Tile,
  line: string,
  lineHeight: number,
  fontSize?: number,
  expanded = false,
) {
  // A table row with a tall expression has its own, larger 1lh. Divide by
  // the row's logical height so every row still has the same column widths.
  const unit = tile.inline ? lineHeight : tile.height
  let width = tile.width / (expanded ? 2 * unit : unit) + 'lh'
  let height = tile.height / unit + 'lh'
  // After a file replacement Monaco can retain a previous formula's double
  // height on an ordinary row. Compare live lh to em so font zoom cancels
  // out. Above the midpoint the taller drawing takes over at the same x.
  if (tile.alternate && fontSize) {
    const midpoint = (1.5 * lineHeight) / fontSize + 'em'
    const delta = expanded ? '1lh - ' + midpoint : midpoint + ' - 1lh'
    // Saturate at the maximum supported tile width for a one-pixel delta.
    const fit = (max: string) => `clamp(0px, (${delta}) * 8192, ${max})`
    width = fit(width)
    height = fit(height)
  }
  const source = '-' + columns(line.slice(tile.from, tile.to)) + 'ch'
  // Use the editor's character width for the list prefix, independently of
  // each row's line height. Cancel its advance along with the image width.
  const left = !expanded && tile.indent ? tile.indent + 'ch' : '0'
  const extent =
    tile.alternate && fontSize
      ? 'calc(-1 * ' + width + ')'
      : tile.indent
        ? 'calc(-' + width + ' - ' + left + ')'
        : '-' + width
  const overlap = tile.inline ? source : 'max(' + extent + ', ' + source + ')'
  return { width, height, margin: '0 ' + overlap + ' 0 ' + left }
}

function formula(
  tex: string,
  display: boolean,
  size: number,
  limit: number,
  color: string,
  prose = false,
) {
  const math = typeset(tex, display, prose)
  if (!math) return
  const scale = Math.min(size / 1000, limit / math.height)
  const width = Math.ceil(math.width * scale),
    height = math.height * scale
  // A valid box or matrix can exceed three em. Fit its full bounding box,
  // even when the editor uses compact line heights.
  if (width > 4096 || width < 1 || height < 1) return
  return {
    width,
    height,
    baseline: math.ascent * scale,
    svg:
      '<svg width="' +
      width +
      '" height="' +
      height +
      '" viewBox="' +
      math.box +
      '" color="' +
      color +
      '">' +
      math.paths +
      '</svg>',
  }
}

type Fragment = { width: number; svg: string }
function rich(
  parts: Piece[],
  o: Options,
  lineHeight: number,
  size: number,
  bold: boolean,
  title = false,
  prose = false,
): Fragment {
  const c = o.dark ? palettes.dark : palettes.light
  let svg = '',
    x = 0
  const roomy = !title && lineHeight > size * 2
  // Use the same TeX em for all expressions sharing the row. Fractions
  // already use smaller script glyphs for the numerator and denominator.
  const mathSize = size * (roomy ? (prose ? 1.3 : 1.22) : 1.1)
  const textBaseline = lineHeight / 2 + size * 0.36
  for (const [index, part] of parts.entries()) {
    if (!part.text) continue
    const math =
      part.style === 'math' &&
      o.math &&
      formula(part.text, false, mathSize, lineHeight - (roomy ? size * 0.46 : 2), c.ink, prose)
    if (math) {
      // Add a thin space after a tight label, e.g. "RBF):$...$". A
      // full-width CJK colon or a typed space already separates the math.
      if (prose && parts[index - 1]?.text.endsWith(':')) x += Math.round(size * 0.25)
      const free = lineHeight - math.height
      const y = prose ? Math.max(1, Math.min(free - 1, textBaseline - math.baseline)) : free / 2
      svg += `<g transform="translate(${x} ${y})">${math.svg}</g>`
      x += math.width + (roomy ? Math.round(size * 0.28) : 1)
      continue
    }
    const code = part.style === 'code'
    const raw = part.source ?? part.text
    const text = title && !x && !code ? raw.trimStart() : raw
    if (!text) continue
    // The half-width alternate removes the leading half-em built into CJK
    // opening punctuation. Use the original glyph if a font lacks 'halt'.
    const opener = title && !x && !code && /^[【（《「『〈〔［｛〖]/u.test(text)
    const label = opener
      ? `<tspan style="font-feature-settings:'halt'">${text[0]}</tspan>` + escape(text.slice(1))
      : escape(text)
    const color = code ? c.code : part.style === 'break' ? c.muted : title ? c.title : c.ink
    const weight = bold || part.style === 'bold' ? 600 : 400
    const font =
      code || prose
        ? '"Sarasa Term SC",Menlo,monospace'
        : '"PingFang SC","Microsoft YaHei",sans-serif'
    const fontSize = code ? Math.round(size * 0.92) : size
    const cells = columns(text) - Number(opener)
    const width = Math.max(1, Math.ceil(cells * fontSize * (code ? 0.605 : prose ? 0.5 : 0.533)))
    if (code) {
      const chipHeight = Math.min(lineHeight - 4, size * 1.45)
      svg +=
        '<rect x="' +
        x +
        '" y="' +
        (lineHeight - chipHeight) / 2 +
        '" width="' +
        (width + 8) +
        '" height="' +
        chipHeight +
        '" rx="3" fill="' +
        c.chip +
        '"/>'
      x += 4
    }
    svg +=
      '<text x="' +
      x +
      '" y="' +
      (lineHeight / 2 + fontSize * 0.36) +
      '" font-family=\'' +
      font +
      '\' font-size="' +
      fontSize +
      '" font-weight="' +
      weight +
      '" font-style="' +
      (part.style === 'em' ? 'italic' : 'normal') +
      '" textLength="' +
      width +
      '" lengthAdjust="spacingAndGlyphs" fill="' +
      color +
      '" xml:space="preserve">' +
      label +
      '</text>'
    x += width + (code ? 4 : 0)
  }
  return { width: x, svg }
}

// Only an explicit break token can split a cell. Keep the source row, gutter,
// and other cells at their original size, even if this cell has several lines.
function cellContent(
  cell: Cell,
  o: Options,
  height: number,
  size: number,
  header: boolean,
): Fragment {
  if (!cell.parts.some((part) => part.style === 'break'))
    return rich(cell.parts, o, height, size, header)
  const lines: Piece[][] = [[]]
  for (const part of cell.parts) {
    if (part.style === 'break') lines.push([])
    else lines[lines.length - 1].push(part)
  }
  const step = height / lines.length
  const natural = Math.max(step, size * 1.1)
  const scale = step / natural
  const rows = lines.map((line) => rich(line, o, natural, size, header))
  const width = rows.reduce((w, row) => Math.max(w, row.width), 0)
  const align = cell.align === 'left' ? 0 : cell.align === 'right' ? 1 : 0.5
  const svg = rows
    .map((row, i) => {
      const x = (width - row.width) * align
      return `<g transform="translate(${x} ${i * natural})">${row.svg}</g>`
    })
    .join('')
  return { width: Math.ceil(width * scale), svg: `<g transform="scale(${scale})">${svg}</g>` }
}

export function render(block: Block, lines: string[], o: Options): Tile[] {
  const { first, last } = block
  const c = o.dark ? palettes.dark : palettes.light
  // Native inline image attachments align to the text baseline. A full
  // line-height box would push the surrounding paragraph below its neighbors.
  const size = Math.min(o.size, Math.floor(o.height * 0.8))
  const standalone = block.kind === 'math' && block.display && first === last
  const displayRow = standalone && displayRows.some((re) => re.test(lines[first]))
  const compactRow = standalone && !displayRow && hasTallInlineMath(lines[first])
  // A lone $...$ or \(...\) can use the full row, but still uses TeX
  // text style. Reserve three lines only for explicit display delimiters.
  const multiplier = displayRow && o.tallDisplay ? 3 : compactRow && o.tallInline ? 2 : 1
  const h = block.from === undefined ? o.height * multiplier : Math.round(o.height * 0.62)
  const count = last - first + 1
  const indent =
    block.kind === 'table' && block.alignPrefix ? columns(block.alignPrefix, o.tabSize) : 0
  const tiles: Tile[] = []
  const draw = (line: number, w: number, body: string, height = h, extra?: string) => {
    // Leave any explicit quote marker visible. Only add the distance still
    // needed to reach the previous item's text column.
    const quote = block.kind === 'table' ? (quotePrefix.exec(lines[line])?.[0].trimEnd() ?? '') : ''
    const from = block.from ?? quote.length,
      to = block.to ?? lines[line].length
    const width = Math.ceil(w)
    if (!body || width < 1 || width > 8192 || body.length > 290000) return
    // Intrinsic width/height force Chromium's generated content to stay at
    // its original size even when the surrounding attachment scales.
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}">${body}</svg>`
    const alternate = extra
      ? `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height * 2}">${extra}</svg>`
      : undefined
    tiles.push({
      line,
      from,
      to,
      svg,
      width,
      height,
      inline: block.from !== undefined,
      indent: Math.max(0, indent - columns(quote, o.tabSize)),
      alternate,
    })
  }
  if (block.kind === 'table' && o.tables) {
    if (count > 400 || count * block.rows[0].length > 2400) return []
    const pad = Math.round(size * 0.9)
    // Indented rows can be scoped as list continuations by the editor.
    // Match the same physical lines as the TextMate rule, including headers.
    const rowHeight = (n: number) => {
      const line = lines[n]
      const tall = tallRow.test(line) ? o.tallCells : o.tallInline && hasTallInlineMath(line)
      return tall ? 2 * h : h
    }
    const header = rowHeight(first)
    const widths = block.rows[0].map(() => size * 2)
    const rowData = block.rows.map((row, i) => {
      const rh = i === 0 ? header + h : rowHeight(first + i + 1)
      const fragments = row.map((cell, j) => {
        const fragment = cellContent(cell, o, rh, size, i === 0)
        widths[j] = Math.max(widths[j], fragment.width + 2 * pad)
        return fragment
      })
      return { rh, fragments }
    })
    const width = widths.reduce((a, b) => a + b, 1)
    if (width > 8192) return []
    rowData.forEach(({ rh, fragments }, i) => {
      let x = 0
      let content = ''
      const edges = [0.5]
      for (const [j, f] of fragments.entries()) {
        const alignment = block.rows[i][j].align
        const left =
          alignment === 'right'
            ? widths[j] - f.width - pad
            : alignment === 'center'
              ? (widths[j] - f.width) / 2
              : pad
        content += '<g transform="translate(' + (x + left) + ' 0)">' + f.svg + '</g>'
        x += widths[j]
        edges.push(x + 0.5)
      }
      const paint = (height: number, offset = 0) => {
        const grid =
          edges.map((x) => `M${x} 0V${height}`).join(' ') +
          (i === 0 ? ` M0 .5H${width}` : '') +
          ` M0 ${height - 0.5}H${width}`
        return `<rect width="${width}" height="${height}" fill="${i === 0 ? c.head : c.base}"/><g transform="translate(0 ${offset})">${content}</g><path d="${grid}" stroke="${c.grid}" fill="none"/>`
      }
      const body = paint(rh)
      // The Markdown delimiter is a real editor row. Share it with the
      // header so every data row and Line Note stays on its original line.
      if (i === 0) {
        const clip = (svg: string) => `<g transform="translate(0 -${header})">${svg}</g>`
        draw(first, width, body, header, header === h ? paint(rh + h, h) : undefined)
        draw(first + 1, width, clip(body), h, clip(paint(rh + h)))
      } else draw(first + i + 1, width, body, rh, rh === h ? paint(2 * h, h / 2) : undefined)
    })
  } else if (block.kind === 'mathLine' && o.math) {
    const height = o.height * (o.tallInline ? 2 : 1)
    const row = rich(block.parts, o, height, size, false, false, true)
    draw(first, row.width, row.svg, height)
  } else if (block.kind === 'math' && o.math) {
    if (count > 32) return []
    const available = h * count
    const m = formula(
      block.tex,
      block.display && !compactRow,
      // MathJax capitals occupy about 0.68em. At 1.2x they sit just
      // below the height of adjacent CJK text.
      size * (block.display ? 1.2 : 1.1),
      block.display
        ? available - (available >= o.height * 3 ? Math.round(size * 0.55) : 2)
        : available,
      c.ink,
      compactRow,
    )
    if (!m) return []
    const x = block.display ? 14 : 2
    for (let i = 0; i < count; i++)
      draw(
        first + i,
        m.width + x * 2,
        '<g transform="translate(' +
          x +
          ' ' +
          ((available - m.height) / 2 - i * h) +
          ')">' +
          m.svg +
          '</g>',
      )
  } else if (block.kind === 'heading' && o.headings) {
    const bar = block.level <= 2 ? 3 : 2
    const f = rich(
      block.parts,
      o,
      h,
      Math.min(Math.floor(h * 0.81), size + (block.level === 1 ? 3 : block.level === 2 ? 1 : 0)),
      true,
      true,
    )
    if (f.width)
      draw(
        first,
        f.width + bar,
        '<rect x="0" y="3" width="' +
          bar +
          '" height="' +
          (h - 6) +
          '" rx="1" fill="' +
          (block.level === 1 ? c.accent : c.grid) +
          `"/><g transform="translate(${bar} 0)">` +
          f.svg +
          '</g>',
      )
  }
  return tiles.length === count ? tiles : []
}
