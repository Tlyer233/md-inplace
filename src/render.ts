import { typeset } from './formula'
import type { Block, Piece } from './markdown'

export interface Options {
  size: number
  height: number
  dark: boolean
  tables: boolean
  math: boolean
  rules: boolean
  headings: boolean
}
export interface Tile {
  // The range follows the source text, even if the drawing is narrower.
  line: number
  from: number
  to: number
  svg: string
  width: number
  inline: boolean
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
export function columns(s: string) {
  let width = 0
  for (const ch of s) {
    if (/[\p{Mark}\u200d]/u.test(ch)) continue
    width +=
      ch === '\t'
        ? 4
        : /[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe10-\ufe6f\uff01-\uff60\uffe0-\uffe6\u{1f300}-\u{1faff}\u{20000}-\u{3ffff}]/u.test(
              ch,
            )
          ? 2
          : 1
  }
  return width
}

function formula(tex: string, display: boolean, size: number, limit: number, color: string) {
  const math = typeset(tex, display)
  if (!math) return
  const scale = Math.min(size / 1000, limit / math.height)
  const width = Math.ceil(math.width * scale),
    height = math.height * scale
  if (width > 4096 || width < 1 || height < 1 || scale * 1000 < size * 0.52) return
  return {
    width,
    height,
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
  for (const part of parts) {
    if (!part.text) continue
    const math =
      part.style === 'math' && o.math && formula(part.text, false, size * 1.1, lineHeight - 2, c.ink)
    if (math) {
      svg +=
        '<g transform="translate(' + x + ' ' + (lineHeight - math.height) / 2 + ')">' + math.svg + '</g>'
      x += math.width + 1
      continue
    }
    const text = part.source ?? part.text
    const code = part.style === 'code'
    const color = code ? c.code : part.style === 'break' ? c.muted : title ? c.title : c.ink
    const weight = bold || part.style === 'bold' ? 600 : 400
    const font = code ? '"Sarasa Term SC",Menlo,monospace' : '"PingFang SC","Microsoft YaHei",sans-serif'
    const fontSize = code ? Math.round(size * 0.92) : size
    const width = Math.max(1, Math.ceil(columns(text) * fontSize * (code ? 0.605 : 0.533)))
    if (code) {
      svg +=
        '<rect x="' +
        x +
        '" y="2" width="' +
        (width + 8) +
        '" height="' +
        (lineHeight - 4) +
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
      escape(text) +
      '</text>'
    x += width + (code ? 4 : 0)
  }
  return { width: x, svg }
}

export function render(block: Block, lines: string[], o: Options): Tile[] {
  const { first, last } = block
  const c = o.dark ? palettes.dark : palettes.light
  // Native inline image attachments align to the text baseline. A full
  // line-height box would push the surrounding paragraph below its neighbors.
  const size = Math.min(o.size, Math.floor(o.height * 0.8))
  const h = block.from === undefined ? o.height : Math.round((o.height + size * 0.75) / 2)
  const count = last - first + 1
  const tiles: Tile[] = []
  const draw = (line: number, w: number, body: string) => {
    const from = block.from ?? 0,
      to = block.to ?? lines[line].length
    const width = Math.ceil(w)
    if (!body || width < 1 || width > 8192 || body.length > 290000) return
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      width +
      '" height="' +
      h +
      '" viewBox="0 0 ' +
      width +
      ' ' +
      h +
      '">' +
      body +
      '</svg>'
    tiles.push({ line, from, to, svg, width, inline: block.from !== undefined })
  }
  if (block.kind === 'table' && o.tables) {
    if (count > 400 || count * block.rows[0].length > 2400) return []
    const pad = Math.round(size * 0.7)
    const widths = block.rows[0].map(() => size * 2)
    const rowData = block.rows.map((row, i) => {
      const rh = i === 0 ? 2 * h : h
      const fragments = row.map((cell, j) => {
        const fragment = rich(cell.parts, o, rh, size, i === 0)
        widths[j] = Math.max(widths[j], fragment.width + 2 * pad)
        return fragment
      })
      return { rh, fragments }
    })
    const width = widths.reduce((a, b) => a + b, 1)
    if (width > 8192) return []
    rowData.forEach(({ rh, fragments }, i) => {
      let x = 0
      let body =
        '<rect width="' + width + '" height="' + rh + '" fill="' + (i === 0 ? c.head : c.base) + '"/>'
      let path = 'M.5 0V' + rh
      for (const [j, f] of fragments.entries()) {
        const alignment = block.rows[i][j].align
        const left =
          alignment === 'right'
            ? widths[j] - f.width - pad
            : alignment === 'center'
              ? (widths[j] - f.width) / 2
              : pad
        body += '<g transform="translate(' + (x + left) + ' 0)">' + f.svg + '</g>'
        x += widths[j]
        path += ' M' + (x + 0.5) + ' 0V' + rh
      }
      if (i === 0) path += ' M0 .5H' + width
      path += ' M0 ' + (rh - 0.5) + 'H' + width
      body += '<path d="' + path + '" stroke="' + c.grid + '" fill="none"/>'
      // The Markdown delimiter is a real editor row. Share it with the
      // header so every data row and Line Note stays on its original line.
      if (i === 0) {
        draw(first, width, body)
        draw(first + 1, width, '<g transform="translate(0 -' + h + ')">' + body + '</g>')
      } else draw(first + i + 1, width, body)
    })
  } else if (block.kind === 'math' && o.math) {
    if (count > 32) return []
    const available = h * count
    const m = formula(
      block.tex,
      block.display,
      size * (block.display ? 1.32 : 1.1),
      available - 2,
      c.ink,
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
  } else if (block.kind === 'rule' && o.rules) {
    draw(first, 640, '<path d="M0 ' + (Math.floor(h / 2) + 0.5) + 'H640" stroke="' + c.grid + '"/>')
  } else if (block.kind === 'heading' && o.headings) {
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
        f.width + 16,
        '<rect x="0" y="3" width="' +
          (block.level <= 2 ? 3 : 2) +
          '" height="' +
          (h - 6) +
          '" rx="1" fill="' +
          (block.level === 1 ? c.accent : c.grid) +
          '"/><g transform="translate(11 0)">' +
          f.svg +
          '</g>',
      )
  }
  return tiles.length === count ? tiles : []
}
