import { typeset } from './formula'
import { hasTallInlineMath, type Block, type Cell, type Piece } from './markdown'
import grammar from '../syntaxes/table.tmLanguage.json'

// Use the very same rule as the TextMate injection. A mismatch would make
// one SVG span only half a row (or twice its width) when the editor zooms.
export const tallCellScope = grammar.patterns[0].name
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
  tallInline: boolean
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
        : /[\p{Emoji_Presentation}\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3ffff}]/u.test(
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
  const unit = tile.height
  let width = tile.width / (expanded ? 2 * unit : unit) + 'lh'
  let height = '1lh'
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
  const cells = columns(line.slice(tile.from, tile.to))
  if (tile.inline) {
    // Attach one character inside the opening delimiter. Clicks on the
    // image then enter the formula, while the two outer carets stay free.
    // VS Code passes verticalAlign through per-instance renderOptions.
    // The offset mirrors the baseline inside the row-sized SVG.
    return {
      width,
      height,
      verticalAlign: 'calc(0.36em - 0.5lh)',
      margin: '0 -' + (cells - 1) + 'ch 0 -1ch',
    }
  }
  const source = '-' + cells + 'ch'
  const extent = tile.alternate && fontSize ? 'calc(-1 * ' + width + ')' : '-' + width
  const overlap = 'max(' + extent + ', ' + source + ')'
  return { width, height, margin: '0 ' + overlap + ' 0 0' }
}

// Use the same TeX em for tall formulas in text and table cells.
const tallMathScale = 1.22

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
): Fragment {
  const c = o.dark ? palettes.dark : palettes.light
  let svg = '',
    x = 0
  const roomy = !title && lineHeight > size * 2
  const mathSize = size * (roomy ? tallMathScale : 1.1)
  // One stroke per contiguous span, even across nested bold, code
  // and math. Each explicit line break starts a separate rich fragment.
  let strikeStart: number | undefined
  const finishStrike = () => {
    if (strikeStart === undefined) return
    if (x > strikeStart) {
      const y = lineHeight / 2 + size * 0.04
      const overhang = size * 0.09
      svg +=
        '<line x1="' +
        (strikeStart - overhang) +
        '" x2="' +
        (x + overhang) +
        '" y1="' +
        y +
        '" y2="' +
        y +
        '" stroke="' +
        c.ink +
        '" stroke-width="' +
        Math.max(1, size * 0.09) +
        '" stroke-linecap="round"/>'
    }
    strikeStart = undefined
  }
  for (const part of parts) {
    if (!part.text) continue
    if (part.strike) strikeStart ??= x
    else finishStrike()
    const math =
      part.style === 'math' &&
      o.math &&
      formula(part.text, false, mathSize, lineHeight - (roomy ? size * 0.46 : 2), c.ink)
    if (math) {
      const y = (lineHeight - math.height) / 2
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
    const color = code
      ? c.code
      : part.strike || part.style === 'break'
        ? c.muted
        : title
          ? c.title
          : c.ink
    const weight = bold || part.style === 'bold' ? 600 : 400
    const font = code
      ? '"Sarasa Term SC",Menlo,monospace'
      : '"PingFang SC","Microsoft YaHei",sans-serif'
    const fontSize = code ? Math.round(size * 0.92) : size
    const cells = columns(text) - Number(opener)
    const width = Math.max(1, Math.ceil(cells * fontSize * (code ? 0.605 : 0.533)))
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
  finishStrike()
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
  const size = Math.min(o.size, Math.floor(o.height * 0.8))
  const tall =
    block.kind === 'math' && !block.display && o.tallInline && hasTallInlineMath(lines[first])
  const h = tall ? 2 * o.height : o.height
  const count = last - first + 1
  const tiles: Tile[] = []
  const draw = (line: number, w: number, body: string, height = h, extra?: string) => {
    // Tables replace the entire physical row, including container markers.
    const from = block.from ?? 0,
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
  } else if (block.kind === 'math' && o.math) {
    if (count > 32) return []
    const available = h * count
    const m = formula(
      block.tex,
      block.display,
      // MathJax capitals occupy about 0.68em. At 1.2x they sit just
      // below the height of adjacent CJK text.
      size * (tall ? tallMathScale : 1.2),
      available - (block.display ? Math.round(size * 0.55) : tall ? size * 0.46 : 2),
      c.ink,
      !block.display,
    )
    if (!m) return []
    const x = block.display ? 14 : block.from === 0 ? 0 : 2
    const free = available - m.height
    const y = block.display
      ? free / 2
      : Math.max(1, Math.min(free - 1, h / 2 + size * 0.36 - m.baseline))
    for (let i = 0; i < count; i++)
      draw(
        first + i,
        m.width + x * 2,
        '<g transform="translate(' + x + ' ' + (y - i * h) + ')">' + m.svg + '</g>',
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
