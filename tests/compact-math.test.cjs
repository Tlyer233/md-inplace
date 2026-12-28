const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseDocument, active, inlineScope } = require('../.test/markdown.js')
const { render, attachmentSize } = require('../.test/render.js')
const options = {
  size: 12,
  height: 18,
  dark: true,
  math: true,
  tables: true,
  headings: true,
  code: true,
  rules: true,
  tallCells: true,
  tallInline: true,
}
const tiles = (source, opts = options) =>
  parseDocument(source).flatMap((b) => render(b, source.split('\n'), opts))
const formulaMetrics = (row) =>
  [
    ...row.svg.matchAll(
      /<g transform="translate\([\d.]+ ([\d.]+)\)"><svg width="[\d.]+" height="([\d.]+)" viewBox="0 ([-.\d]+) [\d.]+ ([\d.]+)"/g,
    ),
  ].map(([, y, height, minY, vbHeight]) => {
    const scale = Number(height) / Number(vbHeight)
    return {
      em: 1000 * scale,
      baseline: Number(y) - Number(minY) * scale,
      y: Number(y),
      height: Number(height),
    }
  })
const sample = ['| 名称 | 数值 |', '|---|---|', '| A | 1 |']
test('prose immediately after a table keeps its original line, selection and inline formatting', () => {
  for (const text of [
    '这是普通正文。',
    '文本 \\| 竖线',
    'command \x60a | b\x60 here',
    '计算 $|x|$ 的值',
    '$$|A\\cap B|$$',
  ]) {
    const lines = [...sample, text, '# 标题']
    const blocks = parseDocument(lines.join('\r\n')),
      table = blocks[0]
    assert.deepEqual([table.first, table.last, table.rows.length], [0, 2, 2])
    assert.ok(
      !active(table, [{ start: { line: 3, character: 0 }, end: { line: 3, character: 0 } }]),
    )
    assert.equal(blocks.at(-1).first, 4)
    if (text.includes('$') || text.includes('\x60')) assert.equal(blocks[1].first, 3)
  }
})
test('consecutive tables can differ in size, alignment and outer pipes', () => {
  const right = ['甲 | 乙 | 丙', ':---|---:|:---:', 'a|b|c']
  for (const second of [sample, right]) {
    const blocks = parseDocument([...sample, ...second, '下文'].join('\n'))
    assert.deepEqual(
      blocks.map((b) => [b.kind, b.first, b.last]),
      [
        ['table', 0, 2],
        ['table', 3, 5],
      ],
    )
    assert.equal(blocks[1].rows[1].length, second === right ? 3 : 2)
  }
  const blocks = parseDocument(['A|B', '---|---', '1|2', '3|4', '末尾'].join('\n'))
  assert.equal(blocks[0].last, 3)
})
test('tables stop at code and formulas even without blank lines', () => {
  const blocks = parseDocument(
    [...sample, '~~~text', ...sample, '~~~', '$$', 'A=B', '$$'].join('\n'),
  )
  assert.deepEqual(
    blocks.map((b) => [b.kind, b.first, b.last]),
    [
      ['table', 0, 2],
      ['code', 3, 7],
      ['math', 8, 10],
    ],
  )
})
const boxed = '\\boxed{Accuracy=\\frac{7+2+2+2}{14}=\\frac{13}{14}}'
test('explicit display math retains a three-line area with capitals close to body size', () => {
  for (const source of [
    '$$\nAccuracy=\\frac{\\text{预测正确数量}}{\\text{总样本数量}}\n$$',
    '$$\n' + boxed + '\n$$',
    '\\[\n' + boxed + '\n\\]',
  ]) {
    const rendered = tiles(source)
    const [t] = rendered
    assert.ok(t && !t.inline)
    assert.equal(rendered.length, 3)
    assert.equal(t.height, 18)
    const [m] = formulaMetrics(t)
    assert.ok(Math.abs(m.em - 1.2 * options.size) < 1e-6)
    assert.ok(m.height < t.height * 3 && m.y > 0)
    const css = attachmentSize(t, source, 18)
    assert.equal(css.height, '1lh')
    if (source.includes('boxed')) assert.match(t.svg, /menclose/)
    else assert.match(t.svg.replace(/<[^>]+>/g, ''), /预测正确数量/)
    assert.ok(rendered.every((row, i) => row.to === source.split('\n')[i].length))
  }
})
test('mixed text with a tall expression shares a baseline, ordinary math stays per formula', () => {
  for (const source of [
    '结果为 \\(' + boxed + '\\)。',
    '分数 $$\\frac{1}{2}$$ 结束',
    '例 $\\boxed{x}$ 和 $y$',
    '例 \\[\\frac12+x\\]。',
  ]) {
    const [t] = tiles(source)
    assert.ok(t && t.height === 36 && t.inline)
    assert.ok(t.from > 0 && t.to < source.length)
    assert.match(t.svg, /data-mml-node="math"/)
  }
  assert.deepEqual(
    parseDocument('普通 $x$ 和 $y_i$').map((t) => t.kind),
    ['math', 'math'],
  )
  const code = '\x60$$\\boxed{x}$$\x60'
  assert.equal(parseDocument(code)[0].kind, 'inlineCode')
  assert.deepEqual(tiles('~~~tex\n' + boxed + '\n~~~'), [])
})
test('a Setext underline cannot swallow the accuracy example or its neighbors', () => {
  const text = ['示例', '\\(' + boxed + '\\)', '普通 $x$', '---'].join('\n')
  assert.deepEqual(
    tiles(text).map((t) => t.line),
    [1, 2],
  )
})
test('unsupported macros, resource loading and malformed input stay editable', () => {
  for (const tex of [
    '\\href{https://example.org}{x}',
    '\\includegraphics{x}',
    '\\require{html}',
    '\\badmacro{a}',
    '\\boxed{',
    '\\color{url(https://example.org)}x',
    '\\newcommand{\\foo}{x}',
  ]) {
    assert.deepEqual(tiles('$$' + tex + '$$'), [], tex)
  }
})

const expressions = [
  '\\boxed{Accuracy=\\frac{7+2+2+2}{14}=\\frac{13}{14}}',
  '\\box{x}',
  '\\fbox{OK}',
  '\\text{正确}+\\mathrm{Accuracy}=\\frac{1}{2}',
  '\\left( \\frac{a}{b} \\right)',
  '\\begin{bmatrix}1&2\\\\3&4\\end{bmatrix}',
  '\\begin{cases}x&x>0\\\\0&x\\leq0\\end{cases}',
  '\\begin{aligned}a&=1\\\\b&=2\\end{aligned}',
  '\\begin{align*}x&=1\\\\y&=2\\end{align*}',
  '\\mathbb{R}\\to\\mathcal{G}\\quad\\mathbf{x}',
  '\\binom{n}{k}',
  '\\overset{a}{=}\\xrightarrow[b]{a}\\underbrace{a+b}_{两项}',
  '\\sum_{i=1}^{n}x_i',
  '\\prod_{i=1}^{n}x_i',
  '\\lim_{n\\to\\infty}\\frac{1}{n}',
  '\\iiint_\\Omega f(x,y,z)\\,dx\\,dy\\,dz',
  '\\boldsymbol{\\alpha}+\\bm{v}',
  '\\cancel{x}+\\bcancel{y}+\\xcancel{z}',
  '\\color{blue}{x}',
  '\\bbox[yellow,4px]{x}',
  '\\colorbox{yellow}{Hi}',
  '\\begin{array}{c|c}a&b\\\\c&d\\end{array}',
  '\\begin{pmatrix}1&0\\\\0&1\\end{pmatrix}',
  '\\coloneqq\\mathclap{y}\\xRightarrow{n}',
  '\\Braket{a|b}',
  '\\bra{x}\\ket{y}',
  '\\dv{y}{x}+\\pdv{f}{y}+\\abs{x}+\\norm{y}',
  '\\ce{2H2 + O2 -> 2H2O}',
  '\\pu{22.4 L}',
  '\\upalpha+\\upbeta',
  '\\degree',
  '\\verb|hello|',
  '\\textbf{Hello}',
  '\\text{中文，}\\operatorname{sgn}(x)',
  '\\overbrace{a+b}^{2}',
  '\\begin{CD}A @>a>> B \\\\ @VVcV @VVdV\\\\E @>>b> F\\end{CD}',
  '\\textcolor{red}{a}',
  '\\displaystyle \\frac{1}{2}',
  '\\not\\in\\implies \\centernot\\implies',
  '\\enclose{circle}{x}',
  '\\mathscr{X}',
  '\\boldsymbol{\\alpha}',
  '\\mathbb{1}\\{x_i=1\\}',
  '\\sqrt[3]{x^2+1}',
  '\\omega \\in \\mathbb{R}^n',
  '\\operatorname*{arg\\,max}_{j}\\frac{X_j}{Y_j}',
  '\\begin{equation}E=mc^2\\end{equation}',
  '\\overrightarrow{AB}',
  '\\boxed{\\begin{aligned}a&=1\\\\b&=2\\end{aligned}}',
]
for (const [i, tex] of expressions.entries()) {
  test('local LaTeX ' + (i + 1) + ' ' + tex.slice(0, 50), () => {
    const source = '$$' + tex + '$$'
    const t = tiles(source)
    assert.equal(t.length, 1)
    assert.match(t[0].svg, /data-mml-node="math"/)
    assert.doesNotMatch(t[0].svg, /data-mjx-error|<merror|<image|<script/)
  })
}

test('digits, subscripts and superscripts terminate TeX control words inside prose', () => {
  for (const tex of [
    '\\frac12v^2',
    '\\frac1{2}u',
    '\\frac{1}2',
    '\\tfrac34',
    '\\dfrac25',
    '\\binom42',
    '\\sum_{j=1}^3 j',
    '\\prod_i a_i',
    '\\int_0^1 x dx',
    '\\sum^k_i i',
  ]) {
    for (const [left, right] of [
      ['$', '$'],
      ['\\(', '\\)'],
    ]) {
      const source = '结果 ' + left + tex + right + '。'
      assert.equal(parseDocument(source)[0].kind, 'math', source)
      const [tile] = tiles(source)
      assert.equal(tile.height, options.height * 2)
      assert.match(tile.svg, /data-mml-node="math"/)
    }
  }
})
test('a compact fraction and a regular expression share the same TeX size and baseline', () => {
  for (const source of [
    '示例 $h(v)=\\frac12v^Tv$，约束 $g(v)=v-1$。',
    '计算 $a+b$，再计算 $\\frac12v^2+\\sum_{j=1}^3j$。',
    '**系数** $\\frac12$ 与 *变量* $x_i$。',
  ]) {
    const rows = tiles(source)
    assert.equal(rows.length, 2)
    const [row] = rows
    const metrics = rows.flatMap(formulaMetrics)
    assert.equal(metrics.length, 2, source)
    for (const { em, baseline, y, height } of metrics) {
      assert.ok(Math.abs(em - options.size * 1.22) < 1e-6)
      assert.ok(Math.abs(baseline - (row.height / 2 + options.size * 0.36)) < 1e-6)
      assert.ok(y >= 1 && y + height <= row.height - 1)
    }
  }
  assert.equal(tiles('系数 $\\frac12v$')[0].svg, tiles('系数 $\\frac{1}{2}v$')[0].svg)
})
test('adjacent standalone fractions share the same height with every delimiter', () => {
  const f = 'Q(x)=\\frac{A(x)}{B(x)}'
  const lines = ['$' + f + '$', '\\(' + f + '\\)', '$$' + f + '$$', '\\[' + f + '\\]']
  const rows = tiles(lines.join('\n'))
  assert.deepEqual(
    rows.map((t) => t.height),
    [36, 36, 36, 36],
  )
  assert.equal(rows[0].svg, rows[1].svg)
  assert.equal(rows[2].svg, rows[3].svg)
  assert.equal(rows[0].svg, rows[2].svg)
  for (const [i, t] of rows.entries()) {
    assert.equal(t.to, lines[i].length)
    assert.equal(attachmentSize(t, lines[i], 18).height, '1lh')
    assert.ok(Math.abs(formulaMetrics(t)[0].em - 1.22 * options.size) < 1e-6)
  }
  const compact = tiles(lines.join('\n'), { ...options, tallInline: false })
  assert.ok(compact.every((t) => t.height === 18 && formulaMetrics(t)[0].height <= 16))
  for (const source of ['$' + boxed + '$', '\\(' + boxed + '\\)']) {
    const [t] = tiles(source)
    assert.equal(t.height, 36)
    assert.match(t.svg, /menclose/)
  }
})
test('a tall boxed factor keeps the same baseline and outer scale as a simple factor', () => {
  const inner = '\\exp\\left(-\\frac{\\|v-u\\|^2}{2s^2}\\right)'
  const prefix = '\\sum_{j=1}^3 a_j-\\frac12\\sum_{j=1}^3b_j'
  const source = [
    '  * 甲：$' + prefix + '\\boxed{v^T u}$',
    '  * 乙:$' + prefix + '\\boxed{' + inner + '}$',
    '  * 丙：$' + prefix + '\\box{' + inner + '}$',
  ].join('\n')
  for (const size of [10, 12, 20]) {
    const rows = tiles(source, { ...options, size, height: size * 1.5 })
    assert.equal(rows.length, 3)
    for (const row of rows) {
      const [m] = formulaMetrics(row)
      assert.equal(row.height, 3 * size)
      assert.ok(Math.abs(m.em - size * 1.22) < 1e-6)
      assert.ok(Math.abs(m.baseline - (row.height / 2 + size * 0.36)) < 1e-6)
      assert.ok(m.height <= size * 2.1)
      assert.match(row.svg, /data-mml-node="menclose"/)
    }
    assert.match(rows[1].svg, /data-mml-node="menclose"[^>]*scale\(0\./)
  }
})
test('a prose box cannot leak its dimensions into a table cell or display block', () => {
  const expr = '$\\boxed{\\frac{x^2}{y^2}}$'
  const table = '|a|b|\n|---|---|\n|a|' + expr + '|'
  const before = tiles(table)[2].svg
  const [mixed] = tiles('example ' + expr)
  assert.match(mixed.svg, /data-padding="\.1em"/)
  assert.doesNotMatch(before, /data-padding="\.1em"/)
  assert.equal(tiles(table)[2].svg, before)
  assert.doesNotMatch(tiles('$$\n' + expr.slice(1, -1) + '\n$$')[0].svg, /data-padding="\.1em"/)
  assert.deepEqual(tiles('$$\\boxed{\\badmacro{}}$$'), [])
})
test('multi-row fractions use text style even with explicit display style, preserving sum limits', () => {
  const equation = (frac) =>
    '$$\n\\left\\{\\begin{aligned}\nx &= ' +
    frac +
    '{A(x)}{B(x)}\\\\\ny &= ' +
    frac +
    '{f(z)}{g(z)}\n\\end{aligned}\\right.\n$$'
  const metrics = (frac) => {
    const result = tiles(equation(frac))
    assert.equal(result.length, 6)
    assert.ok(result.every((t, i) => t.line === i && t.height === options.height))
    return formulaMetrics(result[0])[0]
  }
  const normal = metrics('\\frac')
  assert.deepEqual(normal, metrics('\\tfrac'))
  assert.deepEqual(normal, metrics('\\dfrac'))
  assert.deepEqual(metrics('\\displaystyle\\frac'), metrics('\\dfrac'))
  const mixed = tiles('$$\n\\begin{aligned}x&=\\sum_{j=1}^3a_j\\\\y&=\\frac12\\end{aligned}\n$$')
  assert.match(mixed[0].svg, /data-mml-node="munderover"/)
})
test('each inline formula owns only its delimiters and TeX, even with bold prose and lists', () => {
  const fragments = [
    '$y$',
    '$$\\frac{1}{2}$$',
    '\\(\\boxed{w}\\)',
    '\\[\\sum_i v_i\\]',
    '$\\dfrac{m}{n}$',
  ]
  const line = '* 📎 **text** ' + fragments.join(' 与 ') + ' end'
  const blocks = parseDocument(line)
  assert.equal(blocks.length, fragments.length)
  assert.ok(blocks.every((t) => t.kind === 'math' && !t.display))
  const rendered = tiles(line)
  assert.deepEqual(
    rendered.map((t) => line.slice(t.from, t.to)),
    fragments,
  )
  assert.ok(rendered.every((t) => t.height === 36 && t.inline && !t.svg.includes('text**')))
  const selection = (from, to = from) => ({
    start: { line: 0, character: from },
    end: { line: 0, character: to },
  })
  const picked = (...ranges) => blocks.map((t) => active(t, ranges))
  const [a, b, c, d, e] = blocks
  const none = blocks.map(() => false)
  assert.deepEqual(picked(selection(b.from)), none)
  assert.deepEqual(picked(selection(b.to)), none)
  assert.deepEqual(picked(selection(a.to, b.from)), none)
  assert.deepEqual(picked(selection(b.from + 1)), [false, true, false, false, false])
  assert.deepEqual(picked(selection(a.to, c.to - 1)), [false, true, true, false, false])
  assert.deepEqual(picked(selection(d.from, d.to), selection(e.to - 1)), [
    false,
    false,
    false,
    true,
    true,
  ])
})
test('multiplication needs no extra row or border regardless of delimiter', () => {
  const expr =
    'P(X|甲)=' + Array.from({ length: 8 }, (_, i) => 'P(x_' + (i + 1) + '|甲)').join('\\times ')
  const lines = ['$' + expr + '$', '$$' + expr + '$$', '\\(' + expr + '\\)', '\\[' + expr + '\\]']
  const rows = tiles(lines.join('\n'))
  assert.equal(rows.length, 4)
  assert.equal(new Set(rows.map((t) => t.svg)).size, 1)
  for (const t of rows) {
    assert.equal(t.height, options.height)
    assert.equal(t.from, 0)
    assert.ok(t.inline)
    assert.equal(t.svg.match(/data-c="D7"/g).length, 7)
    assert.doesNotMatch(t.svg, /menclose/)
    const [m] = formulaMetrics(t)
    assert.ok(m.y >= 1 && m.height + m.y <= t.height - 1)
  }
})
test('only a pair of separate delimiter lines creates a display block', () => {
  for (const [a, b] of [
    ['$$', '$$'],
    ['\\[', '\\]'],
  ]) {
    const line = a + ' x^2 + y^2 ' + b
    const [inline] = parseDocument(line)
    assert.ok(!inline.display && inline.from === 0 && inline.to === line.length)
    const source = ['  ' + a + '   ', 'x^2 + y^2', '  ' + b, '下一行'].join('\r\n')
    const [block] = parseDocument(source)
    assert.ok(block.display)
    assert.deepEqual([block.first, block.last], [0, 2])
    for (const n of [0, 1, 2]) {
      const point = { line: n, character: 0 }
      assert.ok(active(block, [{ start: point, end: point }]))
    }
    assert.equal(tiles(source).length, 3)
    assert.deepEqual(parseDocument(a + '\nplain\nx ' + b), [])
    assert.deepEqual(parseDocument(a + ' x\nmore\n' + b), [])
  }
})
test('single line formulas do not hide their neighbours when one expression is invalid', () => {
  const line = '结果 $a$ 与 $\\badmacro{u}$ 和 $$\\frac12$$。'
  assert.deepEqual(
    tiles(line).map((t) => line.slice(t.from, t.to)),
    ['$a$', '$$\\frac12$$'],
  )
  assert.deepEqual(tiles(line, { ...options, math: false }), [])
  assert.equal(tiles('前 \x60$$x$$\x60 后').length, 0)
  assert.equal(tiles('\\$5 and \\$6').length, 0)
})
test('compact fractions cover aligned rows, cases and the result outside the brace', () => {
  for (const env of ['aligned', 'cases', 'gathered', 'array']) {
    const sample = (cmd, space = '') =>
      '$$\n\\left\\{\\begin{' +
      env +
      '}' +
      (env === 'array' ? '{l}' : '') +
      '\nx=' +
      cmd +
      '{A(u)}{B(u)}\\\\' +
      space +
      '\ny=' +
      cmd +
      '{A(v)}{B(v)}\n\\end{' +
      env +
      '}\\right.\\Rightarrow ' +
      cmd +
      '{A(w)}{B(w)}\n$$'
    const metrics = (cmd, space = '') => formulaMetrics(tiles(sample(cmd, space))[0])[0]
    const t = metrics('\\tfrac')
    assert.deepEqual(metrics('\\dfrac'), t)
    assert.deepEqual(metrics('\\displaystyle\\frac', '[6pt]'), t)
    assert.ok(t.height < options.height * 3)
    assert.ok(t.height > options.height * 2)
    assert.ok(metrics('\\frac', '[-0.4em]').height <= t.height)
  }
  const simple = (cmd) => '$$\n' + cmd + '{A(x)}{B(x)}\n$$'
  const height = (cmd) => formulaMetrics(tiles(simple(cmd))[0])[0].height
  assert.ok(height('\\dfrac') > height('\\tfrac'))
})
test('height rules can start at the dollar after the Markdown tokenizer consumed the marker', () => {
  const rules = require('../syntaxes/display.tmLanguage.json')
    .patterns.filter((p) => p.name === inlineScope)
    .map((p) => new RegExp(p.match, 'y'))
  function matches(prefix, body) {
    return rules.some((re) => {
      re.lastIndex = prefix.length
      return re.test(prefix + body)
    })
  }
  for (const prefix of ['* ', '- ', '+ ', '1. ', '12) ', '   * ', '-\t', '> ', '>', '> > - ']) {
    for (const body of ['$\\frac12$', '$$\\frac{1}{2}$$', '$a=\\sum_i x_i$']) {
      assert.ok(matches(prefix, body), prefix + body)
    }
    assert.ok(!matches(prefix, '$a\\times b$'))
  }
  assert.ok(!matches('\\', '$\\frac12$'))
  assert.ok(!matches('\x60', '$\\frac12$'))
})
test('the same formula has the same rendered em in prose, list items, quotes and tables', () => {
  const expr = '$e=\\frac{1}{8}+\\frac{1}{8}=\\frac{1}{4}$'
  const table = '|a|b|\n|---|---|\n|x|' + expr + '|'
  for (const size of [10, 12, 20]) {
    const opt = { ...options, size, height: size * 1.5 }
    const [ref] = formulaMetrics(tiles(table, opt)[2])
    for (const prefix of ['正文 ', '* ', '1. ', '- ', '> ', '> 1. ', '  + ']) {
      const [tile] = tiles(prefix + expr, opt)
      assert.equal(tile.height, 2 * opt.height)
      const [m] = formulaMetrics(tile)
      assert.equal(m.em, ref.em)
      assert.equal(m.height, ref.height)
      assert.equal(attachmentSize(tile, prefix + expr, opt.height, size).height, '1lh')
    }
  }
})
test('a longer command name, code or a plain variable does not trigger extra height', () => {
  for (const name of ['fraction', 'summary', 'product', 'integral', 'boxedValue', 'x_i']) {
    assert.equal(parseDocument('text $\\' + name + '$')[0].kind, 'math')
  }
  assert.equal(parseDocument('text \x60$\\frac12v$\x60')[0].kind, 'inlineCode')
  assert.equal(parseDocument('text $x_i$')[0].kind, 'math')
  assert.equal(tiles('~~~tex\n$\\frac12v$\n~~~').length, 0)
})
