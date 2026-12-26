const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseDocument, active } = require('../.test/markdown.js')
const { render, columns } = require('../.test/render.js')
const opts = { size: 14, height: 21, dark: true, math: true, tables: true, headings: true, rules: true }
const table = ['| 类别 | 取值 |', '| :--- | ---: |', '| 人 | `identity` |', '| 模型 | $J_i^+$ |']
const example = [
  '# 标题',
  '',
  '简介',
  ...table,
  '',
  '---',
  '',
  '$$',
  'A=\\frac{1}{2}',
  '$$',
  '',
  'a $x_i$ b',
  '$\\app$',
]
const blocks = parseDocument(example.join('\n'))
const run = (text, overrides = {}) =>
  parseDocument(text).flatMap((b) => render(b, text.split('\n'), { ...opts, ...overrides }))
const point = (line, character = 0) => ({ line, character })
const span = (start, end = start) => ({ start, end })

test('table, delimiter, heading, rule and formula locations are original source lines', () => {
  assert.deepEqual(
    blocks.map((b) => [b.kind, b.first, b.last]),
    [
      ['heading', 0, 0],
      ['table', 3, 6],
      ['rule', 8, 8],
      ['math', 10, 12],
      ['math', 14, 14],
      ['math', 15, 15],
    ],
  )
  assert.deepEqual(parseDocument(example.join('\r\n')), blocks)
})
test('cursor in any row exposes every source row of the table', () => {
  for (let line = 3; line <= 6; line++) assert.ok(active(blocks[1], [span(point(line))]))
  for (const line of [0, 1, 2, 7, 8]) assert.ok(!active(blocks[1], [span(point(line))]))
})
test('a partial or enclosing selection and multiple cursors all work', () => {
  assert.ok(active(blocks[1], [span(point(2), point(7))]))
  assert.ok(active(blocks[1], [span(point(2), point(3, 1))]))
  assert.ok(active(blocks[1], [span(point(0)), span(point(6))]))
  assert.ok(!active(blocks[1], [span(point(2), point(3, 0))]))
})
test('inline math reveals only under its own cursor or selection', () => {
  const [m1, m2] = parseDocument('文字 $x$ 和 $y$')
  assert.deepEqual([m1.from, m1.to], [3, 6])
  assert.ok(active(m1, [span(point(0, 4))]))
  assert.ok(!active(m2, [span(point(0, 4))]))
  assert.ok(!active(m1, [span(point(0, 7))]))
})
test('data rows and split header preserve source height and geometry', () => {
  const t = run(table.join('\n'))
  assert.deepEqual(
    t.map((r) => r.line),
    [0, 1, 2, 3],
  )
  assert.ok(
    t.every(
      (r, i) => r.to === table[i].length && r.width === t[0].width && r.svg.includes('height="21"'),
    ),
  )
  assert.match(t[2].svg, /identity/)
  assert.match(t[3].svg, /data-mml-node/)
  assert.deepEqual(
    blocks[1].rows[0].map((c) => c.align),
    ['left', 'right'],
  )
})
test('dollar and bracket forms, multiple formulas and UTF-16 column offsets', () => {
  const str = '测📔试 $a$ \\(b\\)'
  const [first, second] = parseDocument(str)
  assert.equal(first.from, str.indexOf('$'))
  assert.equal(str.slice(second.from, second.to), '\\(b\\)')
  assert.equal(run(str).length, 2)
  assert.equal(run('\\[\na+b=c\n\\]').length, 3)
  assert.equal(run('$$x$$').length, 1)
  assert.equal(columns('中文ab'), 6)
})
test('code fences, inline code, escaped dollars and currency are not formulas', () => {
  const str = ['~~~md', ...example, '~~~', '', '    $x$', '', '`$y$`', 'price $10 or $20', '\\$z$'].join(
    '\n',
  )
  assert.deepEqual(parseDocument(str), [])
})
test('incomplete, unsafe and unsupported formulas keep their original text', () => {
  for (const s of [
    '$$',
    '$$\nabc',
    'a $x',
    'a $\\app$',
    'a $\\includegraphics{x}$',
    'a $\\href{https://example.org}{x}$',
    'a $\\def\\foo{abc}$',
  ])
    assert.deepEqual(run(s), [], s)
})
test('front matter, Setext headings and real rules stay distinct', () => {
  assert.deepEqual(
    parseDocument('---\ntitle: Test\n---\n\nTitle\n---\n\n***').map((b) => b.first),
    [7],
  )
  assert.equal(parseDocument('---\n\ntext\n\n---').length, 2)
})
test('text never supplies an SVG element or a remote image', () => {
  const t = run('| A | B |\n|---|---|\n| <script> | ![img](https://example.org) |')
  assert.match(t[2].svg, /&lt;script&gt;/)
  assert.doesNotMatch(t[2].svg, /<script|<image|https:\/\/example\.org/)
})
test('ragged or oversized rows remain intact as source, escaped pipes work', () => {
  assert.equal(run('| a | b |\n| --- | --- |\n| x | y | z |').length, 0)
  assert.equal(run('| a | b |\n| --- | --- |\n| x | y\\|z |').length, 3)
  assert.equal(run('| a | b |\n| --- | --- |\n| x | ' + '行'.repeat(800) + ' |').length, 0)
})
test('each feature can be turned off, with no partial hiding', () => {
  assert.equal(
    run(example.join('\n'), { headings: false, tables: false, math: false, rules: false }).length,
    0,
  )
  assert.equal(run(table.join('\n'), { math: false }).length, 4)
})
