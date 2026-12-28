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
    [a, b].map((t) => [t.first, t.last, t.alignPrefix]),
    [
      [2, 4, '1. '],
      [6, 8, '2. '],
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
})
test('list markers, multi-digit numbers, tabs and nesting use visual columns', () => {
  for (const [label, indent, tabSize = 4] of [
    ['1. 项目', 3],
    ['10. 项目', 4],
    ['42)  项目', 5],
    ['- 列表', 2],
    ['* 列表', 2],
    ['+ 列表', 2],
    ['1. 父项\n   - 子项', 5],
    ['- 父项\n  1. 子项', 5],
    ['1. 父项\n   12. 子项', 7],
    ['1. 父项\n   - 子项\n     + 三级', 7],
    ['1.\t制表', 4],
    ['1.\t制表', 8, 8],
    ['- 父项\n\t- 子项', 6],
  ]) {
    const lines = [...label.split('\n'), ...table],
      [block] = tables(lines)
    assert.ok(block, label)
    const tiles = render(block, lines, { ...opts, tabSize })
    assert.equal(tiles.length, 3)
    for (const t of tiles) {
      assert.equal(t.indent, indent, label)
      assert.equal(t.from, 0)
      assert.equal(t.to, lines[t.line].length)
      assert.ok(attachmentSize(t, lines[t.line], 18).margin.endsWith(' 0 ' + indent + 'ch'))
    }
  }
})
test('source indentation is not added a second time, including on taller nested rows', () => {
  for (const spaces of [0, 2, 3, 5, 6]) {
    const lines = ['1. 父项', '   - 子项', ...table.map((s) => ' '.repeat(spaces) + s)]
    const [block] = tables(lines)
    assert.ok(block, String(spaces))
    const tiles = render(block, lines, opts)
    assert.deepEqual(
      tiles.map((t) => t.indent),
      [5, 5, 5],
    )
    assert.deepEqual(
      tiles.map((t) => t.height),
      [18, 18, 36],
    )
    assert.ok(tiles.every((t) => t.width === tiles[0].width))
  }
})
test('plain text, a blank line, a separator or an adjacent table resets alignment', () => {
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
    const lines = [...before, ...table],
      last = tables(lines).at(-1)
    assert.ok(last, before.join('/'))
    assert.equal(last.alignPrefix, '')
    assert.equal(last.first, before.length)
    assert.equal(render(last, lines, opts)[0].indent, 0)
  }
})
test('no outer pipes required, and non-tables are left alone', () => {
  const text = ['- 样本', '甲 | 乙', '---|---', '1|2', '后续']
  assert.deepEqual(
    tables(text).map((t) => [t.first, t.last, t.alignPrefix]),
    [[1, 3, '- ']],
  )
  assert.deepEqual(tables(['1. 内容', 'a|b', 'not a delimiter']), [])
  assert.deepEqual(tables(['~~~md', '1. 项目', ...table, '~~~']), [])
  assert.deepEqual(tables(['1. 一段代码', ...table.map((s) => '       ' + s)]), [])
  assert.equal(tables(['> 1. 引用', ...table.map((s) => '> ' + s)])[0].alignPrefix, '> 1. ')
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
  const tiles = render(tables(lines)[0], lines, { ...opts, tallInline: true })
  assert.deepEqual(
    tiles.map((t) => t.height),
    [18, 18, 18, 36, 18],
  )
  assert.ok(tiles.every((t) => t.indent === 3 && t.width === tiles[0].width))
})
test('a formula in a list table header keeps its delimiter and columns aligned', () => {
  const lines = ['- 样本', '  | $x$ | $y$ |', '  |---|---|', '  | 1 | 2 |', '  | A<br/>B | 3 |']
  const tiles = render(tables(lines)[0], lines, opts)
  assert.deepEqual(
    tiles.map((t) => t.height),
    [36, 18, 18, 36],
  )
  assert.ok(tiles[1].svg.includes('translate(0 -36)'))
  for (const t of tiles) assert.equal(t.width, tiles[0].width)
})
test('a reused double-height delimiter keeps its list offset and column geometry', () => {
  const lines = ['1. 项目', ...table]
  const [, t, formula] = render(tables(lines)[0], lines, opts)
  assert.ok(t.alternate.includes('viewBox="0 0 ' + t.width + ' 36"'))
  assert.equal(formula.alternate, undefined)
  const normal = attachmentSize(t, lines[t.line], 18, 12)
  const tall = attachmentSize(t, lines[t.line], 18, 12, true)
  assert.ok(normal.width.includes('2.25em - 1lh'))
  assert.ok(tall.width.includes('1lh - 2.25em'))
  assert.ok(normal.margin.endsWith(' 0 3ch'))
  assert.ok(tall.margin.endsWith(' 0 0'))
})

test('a quote ends before an unprefixed table and does not own table selection', () => {
  for (const [text, prefix] of [
    ['> 如果用', '> '],
    ['>正文', '>'],
    ['>> 二级', '>> '],
    ['> > 二级', '> > '],
    ['> # 小标题', '> '],
    ['> 1. 条目', '> 1. '],
    ['1. > 引用', '1. > '],
    ['1. 外层\n   > 引用', '   > '],
  ]) {
    const lines = [...text.split('\n'), ...table, '下文']
    const [b] = tables(lines)
    assert.equal(b.alignPrefix, prefix)
    assert.equal(b.first, lines.length - 4)
    assert.equal(b.last, lines.length - 2)
    assert.ok(!active(b, [cursor(b.first - 1)]))
    assert.ok(active(b, [cursor(b.first)]))
    assert.ok(render(b, lines, opts).every((t) => t.indent === prefix.length && t.from === 0))
  }
})
test('quoted table rows retain markers exactly once, including inside a list', () => {
  const lines = ['> 1. 分类', '> | A | B |', '>   |---|---|', '> | a | $x$ |']
  const [b] = tables(lines)
  assert.equal(b.rows[1][0].parts[0].text, 'a')
  const tiles = render(b, lines, opts)
  assert.deepEqual(
    tiles.map((t) => t.height),
    [18, 18, 36],
  )
  assert.ok(tiles.every((t) => t.from === 1 && t.indent + t.from === 5))
  const inner = ['> > 说明', ...table.map((line) => '> > ' + line)]
  assert.ok(render(tables(inner)[0], inner, opts).every((t) => t.from === 3 && t.indent === 1))
})
test('blank lines, prose and fenced quotes never lend their prefix to a following table', () => {
  for (const pre of [
    ['> 说明', ''],
    ['> 引用', '普通正文'],
    ['> 引用', '>'],
    ['~~~md', '> 说明', '~~~'],
  ]) {
    assert.equal(tables([...pre, ...table])[0].alignPrefix, '')
  }
  assert.deepEqual(tables(['> ~~~md', ...table.map((t) => '> ' + t), '> ~~~']), [])
  assert.deepEqual(tables(['> 例子', '> | A | B |', '> |---|---|', '> | x | y | z |']), [])
})
