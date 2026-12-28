const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseDocument, active } = require('../.test/markdown.js')
const { render, columns } = require('../.test/render.js')

const opts = { tables: true, math: true, tallCells: true, size: 12, height: 18, dark: true }
const lines = (value) => ['| A | B |', '|---|---|', '| ' + value + ' | **+1** |']
function preview(value, config = opts) {
  const source = lines(value)
  const [block] = parseDocument(source.join('\n'))
  return render(block, source, config)[2]
}
const strokes = (svg) => (svg.match(/<line /g) ?? []).length

test('Unicode long and short strokes match Markdown without changing table geometry', () => {
  for (const sign of ['+', '-']) {
    const text = sign + '1'
    const plain = preview(text)
    const md = preview('~~' + text + '~~')
    assert.equal(strokes(plain.svg), 0)
    assert.equal(strokes(md.svg), 1)
    assert.equal(md.width, plain.width)
    for (const mark of ['\u0336', '\u0335']) {
      const unicode = preview(sign + mark + '1' + mark)
      assert.equal(unicode.svg, md.svg)
      assert.equal(unicode.to, lines(sign + mark + '1' + mark)[2].length)
      assert.doesNotMatch(unicode.svg, /[\u0335\u0336]/)
    }
  }
})
test('only marked graphemes are struck, without discarding accents or changing the source', () => {
  const source = lines('中e\u0301\u0336a\u0336文')
  const [t] = parseDocument(source.join('\r\n'))
  assert.deepEqual(
    t.rows[1][0].parts.map((p) => [p.text, p.strike]),
    [
      ['中', false],
      ['e\u0301a', true],
      ['文', false],
    ],
  )
  assert.equal(t.rows[1][1].parts[0].style, 'bold')
  assert.ok(!t.rows[1][1].parts[0].strike)
  assert.equal(strokes(render(t, source, opts)[2].svg), 1)
  const caret = { line: 2, character: 6 }
  assert.ok(active(t, [{ start: caret, end: caret }]))
  assert.equal(source[2], '| 中e\u0301\u0336a\u0336文 | **+1** |')
})
test('one stroke follows adjacent nested emphasis, code and a rendered formula', () => {
  const { svg } = preview('~~甲**乙**丙 \x60x\x60 $a$~~')
  assert.equal(strokes(svg), 1)
  assert.match(svg, /font-weight="600"[^>]*>乙<\/text>/)
  assert.match(svg, /data-mml-node="math"/)
  assert.ok(svg.indexOf('<line ') > svg.indexOf('data-mml-node="math"'))
  assert.equal(strokes(preview('~~+̶1̶~~').svg), 1)
  assert.equal(strokes(preview('~~甲~~ 乙 ~~丙~~').svg), 2)
})
test('a strike is local to the cell and is painted separately on each explicit line', () => {
  const source = ['| ~~A~~ | B |', '|---|---|', '| ~~上行<br/>下行~~ | +1 |', '| +1 | -1 |']
  const [t] = parseDocument(source.join('\n'))
  const out = render(t, source, opts)
  assert.deepEqual(
    out.map((row) => strokes(row.svg)),
    [1, 1, 2, 0],
  )
  assert.equal(out[2].height, 36)
  assert.ok(out.every((row) => row.width === out[0].width))
})
test('escaped delimiters, code literals and unclosed syntax remain visible', () => {
  for (const value of [
    '\x60~~code~~\x60',
    '\\~\\~text\\~\\~',
    '~~unfinished',
    '~~ spaced ~~',
    'A\u0301',
    'x\u0332',
  ]) {
    assert.equal(strokes(preview(value).svg), 0, value)
  }
  assert.match(preview('\x60~~code~~\x60').svg, />~~code~~<\/text>/)
  assert.match(preview('~~<&>~~').svg, /&lt;&amp;&gt;/)
})
test('the strike stays legible at different text sizes in light and dark themes', () => {
  for (const dark of [false, true])
    for (const size of [10, 12, 24]) {
      const height = size * 1.5
      const { svg } = preview('~~+1~~', { ...opts, dark, size, height })
      const [, x1, x2, y1, y2, stroke, weight] = svg.match(
        /<line x1="([^"]+)" x2="([^"]+)" y1="([^"]+)" y2="([^"]+)" stroke="([^"]+)" stroke-width="([^"]+)"/,
      )
      assert.equal(y1, y2)
      assert.ok(Math.abs(Number(y1) - height / 2) < size * 0.1)
      assert.ok(Number(x2) - Number(x1) >= size)
      assert.equal(stroke, dark ? '#e1e1eb' : '#202331')
      assert.ok(Number(weight) >= 1)
    }
})
test('status emoji have two columns and combining marks add no width', () => {
  for (const value of ['✅', '❌', '+̶1̶', '-̶1̶']) assert.equal(columns(value), 2)
  assert.equal(columns('h₁(x)'), 5)
})
