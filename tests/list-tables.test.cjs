const { test } = require('node:test')
const assert = require('node:assert/strict')
const { parseDocument, active } = require('../.test/markdown.js')
const { render, attachmentSize } = require('../.test/render.js')
const opts = { size: 12, height: 18, dark: true, tables: true, math: true, tallCells: true }
const table = ['| 特征 | Gini |', '| :--- | ---: |', '| **胎生** | $3/8$ |']
const tables = (lines) => parseDocument(lines.join('\n')).filter((b) => b.kind === 'table')
const point = (line, character = 0) => ({ line, character })
const cursor = (line, character = 0) => ({
  start: point(line, character),
  end: point(line, character),
})

function flush(lines, first, extra = {}) {
  const b = tables(lines).find((b) => b.first === first)
  assert.ok(b, lines.join('\n'))
  const tiles = render(b, lines, { ...opts, ...extra })
  assert.equal(tiles.length, b.last - b.first + 1)
  for (const t of tiles) {
    assert.equal(t.from, 0)
    assert.equal(t.to, lines[t.line].length)
    assert.equal(t.width, tiles[0].width)
    for (const alt of t.alternate ? [false, true] : [false]) {
      assert.ok(attachmentSize(t, lines[t.line], 18, 12, alt).margin.endsWith(' 0 0'))
    }
  }
  return tiles
}

test('a flush table after a numbered item owns just its real rows', () => {
  const lines = [
    '## 第一轮迭代',
    '1. 根节点：D(8,6)，Gini(D)=24/49',
    ...table,
    '2. 下一轮',
    ...table,
    '正文',
  ]
  const [a, b] = tables(lines)
  assert.deepEqual(
    [a, b].map((t) => [t.first, t.last]),
    [
      [2, 4],
      [6, 8],
    ],
  )
  assert.equal(a.rows[1][0].parts[0].style, 'bold')
  assert.equal(a.rows[1][1].parts[0].style, 'math')
  assert.equal(a.rows[1][1].align, 'right')
  assert.deepEqual(
    parseDocument(lines.join('\r\n')).filter((t) => t.kind === 'table'),
    [a, b],
  )
  for (let row = 0; row < lines.length; row++)
    assert.equal(active(a, [cursor(row)]), row >= 2 && row <= 4)
  const selection = [{ start: point(1), end: point(3, 2) }]
  assert.ok(active(a, selection) && !active(b, selection))
  flush(lines, 2)
  flush(lines, 6)
})
test('list markers, multi-digit numbers, tabs and nesting never shift the table', () => {
  for (const label of [
    '1. 项目',
    '10. 项目',
    '42)  项目',
    '- 列表',
    '* 列表',
    '+ 列表',
    '1. 父项\n   - 子项',
    '- 父项\n  1. 子项',
    '1. 父项\n   12. 子项',
    '1. 父项\n   - 子项\n     + 三级',
    '1.\t制表',
    '- 父项\n\t- 子项',
  ]) {
    const intro = label.split('\n')
    assert.equal(flush([...intro, ...table], intro.length).length, 3)
  }
})
test('source indentation is hidden, including on taller nested rows', () => {
  for (const spaces of [0, 2, 3, 5, 6]) {
    const lines = ['1. 父项', '   - 子项', ...table.map((s) => ' '.repeat(spaces) + s)]
    assert.deepEqual(
      flush(lines, 2).map((t) => t.height),
      [18, 18, 36],
    )
  }
})
test('tables starting on the same line as a list marker start at column zero', () => {
  for (const [start, rest] of [
    ['- ', '  '],
    ['1. ', '   '],
    ['> * ', '>   '],
    ['- > ', '  > '],
  ]) {
    const lines = table.map((s, i) => (i ? rest : start) + s)
    const [b] = tables(lines)
    assert.deepEqual(b.rows, tables(table)[0].rows)
    assert.equal(flush(lines, 0).length, 3)
    assert.ok(active(b, [cursor(0)]))
    assert.deepEqual(tables([...lines, rest + '|x|y|z|']), [])
  }
})
test('plain text, a blank line, a separator or an adjacent table stays flush', () => {
  for (const before of [
    [],
    ['普通段落'],
    ['1. 列表', ''],
    ['1. 列表', '   正文续行'],
    ['1. 列表', '---'],
    ['1.0 版本'],
    ['- - -'],
    ['    1. code'],
    ['1. 标题', ...table],
  ]) {
    flush([...before, ...table], before.length)
  }
})
test('no outer pipes required, and non-tables are left alone', () => {
  const text = ['- 样本', '甲 | 乙', '---|---', '1|2', '后续']
  assert.deepEqual(
    tables(text).map((t) => [t.first, t.last]),
    [[1, 3]],
  )
  flush(text, 1)
  assert.deepEqual(tables(['1. 内容', 'a|b', 'not a delimiter']), [])
  assert.deepEqual(tables(['~~~md', '1. 项目', ...table, '~~~']), [])
  assert.deepEqual(tables(['1. 一段代码', ...table.map((s) => '       ' + s)]), [])
  flush(['> 1. 引用', ...table.map((s) => '> ' + s)], 1)
})
test('unframed table rows in a list use the native inline math height', () => {
  const lines = [
    '1. 项目',
    '名称 | 说明',
    '---|---',
    '行内 | $x_1$',
    '分式 | $\\frac{1}{2}$',
    '普通 | 文字',
  ]
  assert.deepEqual(
    flush(lines, 1, { tallInline: true }).map((t) => t.height),
    [18, 18, 18, 36, 18],
  )
})
test('a formula in a list table header keeps its delimiter and columns aligned', () => {
  const lines = ['- 样本', '  | $x$ | $y$ |', '  |---|---|', '  | 1 | 2 |', '  | A<br/>B | 3 |']
  const tiles = flush(lines, 1)
  assert.deepEqual(
    tiles.map((t) => t.height),
    [36, 18, 18, 36],
  )
  assert.ok(tiles[1].svg.includes('translate(0 -36)'))
})
test('a reused double-height delimiter keeps its zero offset and column geometry', () => {
  const lines = ['1. 项目', ...table]
  const [, t, formula] = flush(lines, 1)
  assert.ok(t.alternate.includes('viewBox="0 0 ' + t.width + ' 36"'))
  assert.equal(formula.alternate, undefined)
  const normal = attachmentSize(t, lines[t.line], 18, 12)
  const tall = attachmentSize(t, lines[t.line], 18, 12, true)
  assert.ok(normal.width.includes('2.25em - 1lh'))
  assert.ok(tall.width.includes('1lh - 2.25em'))
})
test('a quote ends before an unprefixed table and does not own table selection', () => {
  for (const text of [
    '> 如果用',
    '>正文',
    '>> 二级',
    '> > 二级',
    '> # 小标题',
    '> 1. 条目',
    '1. > 引用',
    '1. 外层\n   > 引用',
  ]) {
    const lines = [...text.split('\n'), ...table, '下文']
    const [b] = tables(lines)
    assert.equal(b.first, lines.length - 4)
    assert.equal(b.last, lines.length - 2)
    assert.ok(!active(b, [cursor(b.first - 1)]))
    assert.ok(active(b, [cursor(b.first)]))
    flush(lines, b.first)
  }
})
test('preview covers every quote marker, including nested quoted tables', () => {
  const lines = ['> 1. 分类', '> | A | B |', '>   |---|---|', '> | a | $x$ |']
  const [b] = tables(lines)
  assert.equal(b.rows[1][0].parts[0].text, 'a')
  assert.deepEqual(
    flush(lines, 1).map((t) => t.height),
    [18, 18, 36],
  )
  flush(['> > 说明', ...table.map((line) => '> > ' + line)], 1)
})
test('blank lines, prose and fenced quotes never lend their prefix to a following table', () => {
  for (const pre of [
    ['> 说明', ''],
    ['> 引用', '普通正文'],
    ['> 引用', '>'],
    ['~~~md', '> 说明', '~~~'],
  ]) {
    flush([...pre, ...table], pre.length)
  }
  assert.deepEqual(tables(['> ~~~md', ...table.map((t) => '> ' + t), '> ~~~']), [])
  assert.deepEqual(tables(['> 例子', '> | A | B |', '> |---|---|', '> | x | y | z |']), [])
})
