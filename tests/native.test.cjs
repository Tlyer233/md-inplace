const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseDocument, active } = require('../.test/markdown.js')
const { render, columns, attachmentSize } = require('../.test/render.js')
const opts = {
  size: 14,
  height: 21,
  dark: true,
  math: true,
  tables: true,
  headings: true,
  rules: true,
}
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
      (r, i) => r.to === table[i].length && r.width === t[0].width && r.height === opts.height,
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
  const str = [
    '~~~md',
    ...example,
    '~~~',
    '',
    '    $x$',
    '',
    '`$y$`',
    'price $10 or $20',
    '\\$z$',
  ].join('\n')
  assert.deepEqual(
    parseDocument(str).map((b) => b.kind),
    ['code', 'code', 'inlineCode'],
  )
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

test('font-only zoom resizes every layer, including inline and multi-row math', () => {
  const rendered = run(example.join('\n'))
  assert.ok(rendered.some((t) => t.inline))
  for (const t of rendered) {
    // The outer SVG needs only a viewBox. Pixel dimensions on nested math
    // glyphs are local SVG coordinates and scale with the outer image.
    assert.ok(
      t.svg.startsWith(
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + t.width + ' ' + t.height + '">',
      ),
    )
    const css = attachmentSize(t, example[t.line], opts.height)
    assert.match(css.width, /^[.\d]+lh$/)
    assert.match(css.height, /^[.\d]+lh$/)
    assert.doesNotMatch(css.margin, /px/)
    if (t.inline) {
      assert.equal(css.height, '1lh')
      assert.equal(css.margin, '0 -4ch 0 -1ch')
      assert.equal(css.verticalAlign, 'calc(0.36em - 0.5lh)')
    } else {
      assert.equal(css.height, '1lh')
      assert.ok(css.margin.includes('-' + css.width))
    }
    for (const h of [10, 18, 39, 57, 18]) {
      const w = parseFloat(css.width) * h
      assert.ok(Math.abs((w * t.height) / t.width - parseFloat(css.height) * h) < 1e-6)
    }
  }
})
test('all heading levels sit flush against their bar with compact opening punctuation', () => {
  for (let level = 1; level <= 6; level++) {
    const line = '#'.repeat(level) + ' 　　【一、符号】'
    const [t] = run(line)
    const bar = level <= 2 ? 3 : 2
    assert.ok(t.svg.includes('width="' + bar + '"'))
    assert.ok(t.svg.includes('translate(' + bar + ' 0)'))
    assert.ok(t.svg.includes("font-feature-settings:'halt'"))
    assert.ok(!t.svg.includes('　'))
    assert.equal(t.to, line.length)
  }
  assert.doesNotMatch(run('# 1')[0].svg, /halt/)
})
test('a long table cell stays on one line and only explicit break tags stack', () => {
  const content = '长内容 '.repeat(65).trim()
  const lines = [
    '| 甲 | 乙 |',
    '|---|---:|',
    '| ' + content + ' | A<br/>B<BR />C<br>D |',
    '| `<br>` | $x$<br />$y$ |',
  ]
  const rows = run(lines.join('\n'))
  assert.equal(rows.length, lines.length)
  assert.ok(rows[2].svg.includes('>' + content + '</text>'))
  assert.equal(rows[2].svg.match(/<text /g).length, 5)
  assert.equal(rows[2].svg.match(/transform="scale\(/g).length, 1)
  assert.doesNotMatch(rows[2].svg, /↵|&lt;br/i)
  assert.match(rows[3].svg, /&lt;br&gt;/)
  assert.equal(rows[3].svg.match(/data-mml-node="math"/g).length, 2)
  assert.ok(rows.every((r) => r.height === opts.height && r.width === rows[0].width))
})
test('fenced code with long lines remains native text and Markdown defaults to no soft wrap', () => {
  const manifest = require('../package.json')
  assert.equal(manifest.contributes.configurationDefaults['[markdown]']['editor.wordWrap'], 'off')
  const doc = ['~~~md', '# text', 'a $x$ <br/> '.repeat(180), ...table, '~~~'].join('\n')
  assert.deepEqual(run(doc), [])
})
test('display-style limits fit a table cell at the default Mac line height', () => {
  const lines = [
    '| 名称 | 公式 |',
    '|---|---|',
    '| 加权错误率 | \\(\\displaystyle \\varepsilon_i= \\sum_{j=1}^n D_i(j)I(h_i(x_j)\\ne y_j)\\) |',
    '| 最终分类器 | \\(\\displaystyle H(x)=\\operatorname{sign}\\!\\left(\\sum_{i=1}^T\\alpha_i h_i(x)\\right)\\) |',
  ]
  const rows = run(lines.join('\n'), { size: 12, height: 18 })
  assert.equal(rows.length, 4)
  for (const row of rows.slice(2)) {
    assert.match(row.svg, /data-mml-node="math"/)
    assert.doesNotMatch(row.svg, /displaystyle/)
    assert.equal(row.height, 18)
  }
})

test('only formula and explicit-break data rows get extra room, without shifting columns', () => {
  const text = [
    '| 名称 | 公式 |',
    '|---|---|',
    '| 权重 | \\(\\displaystyle \\frac{D_i(j)}{2\\varepsilon_i}\\) |',
    '| 普通 | hello |',
    '| 分组 | A<br/>B |',
    '| 分类 | $H(x)=\\displaystyle\\sum_{i=1}^T\\alpha_i h_i(x)$ |',
  ].join('\n')
  const rows = run(text, { tallCells: true }),
    compact = run(text, { tallCells: false })
  assert.deepEqual(
    rows.map((t) => t.height),
    [21, 21, 42, 21, 42, 42],
  )
  const css = rows.map((t) => attachmentSize(t, text.split('\n')[t.line], opts.height))
  for (const zoom of [0.5, 1, 2.4]) {
    const widths = css.map((s, i) => parseFloat(s.width) * rows[i].height * zoom)
    assert.ok(widths.every((w) => Math.abs(w - widths[0]) < 1e-6))
    assert.ok(css.every((s) => s.height === '1lh'))
  }
  for (const i of [2, 5]) {
    const height = (t) => Number(t.svg.match(/<svg width="[^"]+" height="([^"]+)"/)[1])
    assert.ok(height(rows[i]) > height(compact[i]) * 1.7)
    assert.ok(height(rows[i]) < rows[i].height - 4)
  }
  const plain = run('Name|Value\n---|---\nX|$x_1$', { tallCells: true })
  assert.ok(plain.every((t) => t.height === opts.height))
})
test('HTML and Markdown rules exclude YAML, Setext headings and code', () => {
  const lines = [
    '---',
    'title: Note',
    '---',
    '',
    'Text',
    '---',
    '',
    '---',
    '***',
    '___',
    '<hr>',
    '<HR />',
    '<hr/>',
    '<hr onclick="x">',
    '',
    '~~~text',
    '<hr/>',
    '***',
    '~~~',
  ]
  const blocks = parseDocument(lines.join('\n'))
  assert.deepEqual(
    blocks.filter((b) => b.kind === 'rule').map((b) => b.first),
    [7, 8, 9, 10, 11, 12],
  )
  assert.deepEqual(
    blocks.filter((b) => b.kind === 'code').map((b) => [b.first, b.last]),
    [[15, 18]],
  )
})
test('entering any part of a code block exposes both fences, incomplete fences stay visible', () => {
  const lines = [
    'intro',
    '',
    '````python',
    '```',
    '$x$ | # title',
    '````',
    '',
    '~~~js',
    'const k = 3',
    '~~~~',
    '',
    '~~~',
    'unfinished',
  ]
  const blocks = parseDocument(lines.join('\n'))
  assert.deepEqual(
    blocks.map((b) => [b.kind, b.language, b.first, b.last]),
    [
      ['code', 'python', 2, 5],
      ['code', 'js', 7, 9],
    ],
  )
  assert.equal(active(blocks[0], [span(point(1), point(4))]), true)
  for (let row = 2; row <= 5; row++) assert.equal(active(blocks[0], [span(point(row))]), true)
  assert.ok(!active(blocks[0], [span(point(7))]))
  assert.equal(parseDocument('    const t = 1')[0].kind, 'code')
  assert.equal(parseDocument('> ~~~js\n> x\n> ~~~')[0].opening, 2)
})
test('inline code uses UTF-16 offsets, preserves backticks and excludes math', () => {
  const source = '📚 `$x$` 和 `` a ` b `` 及 $y$，\\`escaped\\`'
  const blocks = parseDocument(source)
  assert.deepEqual(
    blocks.map((b) => [b.kind, source.slice(b.from, b.to)]),
    [
      ['inlineCode', '`$x$`'],
      ['inlineCode', '`` a ` b ``'],
      ['math', '$y$'],
    ],
  )
  assert.ok(active(blocks[0], [span(point(0, 4))]))
  assert.ok(!active(blocks[1], [span(point(0, 4))]))
})
