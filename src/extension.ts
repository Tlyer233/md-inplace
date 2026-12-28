import * as v from 'vscode'
import { parseDocument, active, inlineScope, type Block } from './markdown'
import { render, attachmentSize, tallCellScope, type Options } from './render'

const { window: win, workspace: ws } = v
interface Model {
  version: number
  lines: string[]
  blocks: Block[]
}
interface Layer {
  images: v.DecorationOptions[]
  ranges: v.Range[]
  rules?: v.Range[]
  blocks?: v.Range[]
  bars?: v.Range[]
  indent?: v.Range[]
  inlineCode?: v.Range[]
}
const models = new WeakMap<v.TextDocument, Model>()
const rendered = new WeakMap<Block, { key: string; layer: Layer }>()
const displayed = new WeakMap<v.TextEditor, Layer[]>()
const timers = new Map<v.TextDocument, NodeJS.Timeout>()

function options(ed: v.TextEditor): Options {
  const doc = ed.document
  const cfg = ws.getConfiguration('mdInplace', doc)
  const editor = ws.getConfiguration('editor', doc)
  const size = editor.get<number>('fontSize', 14)
  const lh = editor.get<number>('lineHeight', 0)
  const factor = lh > 0 ? lh : process.platform === 'darwin' ? 1.5 : 1.35
  const height = Math.max(8, Math.round(lh >= 8 ? lh : size * factor))
  const dark = [v.ColorThemeKind.Dark, v.ColorThemeKind.HighContrast].includes(
    win.activeColorTheme.kind,
  )
  const colors = editor.get<{
    textMateRules?: { scope: string; settings?: { lineHeight?: number } }[]
  }>('tokenColorCustomizations')
  const hasHeight = (scope: string, multiplier: number) =>
    Array.isArray(colors?.textMateRules) &&
    colors.textMateRules.some(
      (rule) => rule?.scope === scope && rule.settings?.lineHeight === multiplier,
    )
  return {
    size,
    height,
    tabSize: typeof ed.options.tabSize === 'number' ? ed.options.tabSize : 4,
    dark,
    tables: cfg.get('tables', true),
    math: cfg.get('math', true),
    rules: cfg.get('rules', true),
    headings: cfg.get('headings', true),
    code: cfg.get('code', true),
    tallCells: hasHeight(tallCellScope, 2),
    tallInline: hasHeight(inlineScope, 2),
  }
}

function modelFor(doc: v.TextDocument) {
  const cached = models.get(doc)
  if (cached?.version === doc.version) return cached
  const text = doc.getText()
  const model = { version: doc.version, lines: text.split(/\r\n?|\n/), blocks: parseDocument(text) }
  models.set(doc, model)
  return model
}

function layerFor(block: Block, lines: string[], o: Options, key: string): Layer {
  const prior = rendered.get(block)
  if (prior?.key === key) return prior.layer
  const ranges: v.Range[] = [],
    images: v.DecorationOptions[] = []
  const layer: Layer = { ranges, images }
  const { first, last } = block
  const line = (n: number, start = 0) => new v.Range(n, start, n, lines[n].length)
  const point = (n: number, column = 0) => new v.Range(n, column, n, column)
  if (block.kind === 'rule' && o.rules) {
    ranges.push(line(first))
    layer.rules = [point(first)]
  } else if (block.kind === 'code' && o.code) {
    layer.blocks = [new v.Range(first, 0, last, lines[last].length)]
    if (block.opening !== undefined && block.closing !== undefined) {
      ranges.push(line(first, block.opening), line(last, block.closing))
      layer.bars = [line(first)]
      const label = block.language || 'code'
      images.push({
        range: point(first, block.opening),
        renderOptions: {
          before: {
            contentText: '</>  ' + label,
            color: o.dark ? '#a5d6e9' : '#215673',
            fontWeight: '600',
            margin: '0 0 0 0.9em',
          },
        },
      })
      layer.indent = []
      for (let n = first + 1; n < last; n++) if (lines[n].length) layer.indent.push(point(n))
    }
  } else if (block.kind === 'inlineCode' && o.code) {
    const { from, to, ticks } = block
    layer.inlineCode = [new v.Range(first, from, first, to)]
    ranges.push(
      new v.Range(first, from, first, from + ticks),
      new v.Range(first, to - ticks, first, to),
    )
  }
  const tiles = render(block, lines, o)
  for (const t of tiles) {
    const range = new v.Range(t.line, t.from, t.line, t.to)
    const anchor = new v.Position(t.line, t.from + (t.inline ? 1 : 0))
    // Keep the image at a range boundary so it does not inherit the
    // opacity of the hidden source tokens around its insertion point.
    if (t.inline) ranges.push(new v.Range(range.start, anchor), new v.Range(anchor, range.end))
    else if (!range.isEmpty) ranges.push(range)
    const image = (svg: string, expanded = false) => ({
      contentIconPath: v.Uri.parse(
        'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64'),
      ),
      ...attachmentSize(t, lines[t.line], o.height, o.size, expanded),
    })
    images.push({
      range: new v.Range(anchor, anchor),
      renderOptions: {
        before: image(t.svg),
        after: t.alternate ? image(t.alternate, true) : undefined,
      },
    })
  }
  rendered.set(block, { key, layer })
  return layer
}
function eligible(doc: v.TextDocument) {
  return (
    doc.languageId === 'markdown' && ['file', 'vscode-remote', 'untitled'].includes(doc.uri.scheme)
  )
}

export function activate(context: v.ExtensionContext) {
  const hide = win.createTextEditorDecorationType({
    opacity: '0',
    rangeBehavior: v.DecorationRangeBehavior.ClosedClosed,
  })
  const draw = win.createTextEditorDecorationType({
    rangeBehavior: v.DecorationRangeBehavior.ClosedClosed,
  })
  // Keep the body of fenced code as real TextMate tokens, including tabs,
  // whitespace and the active theme's syntax colors.
  const native = {
    rules: win.createTextEditorDecorationType({
      // A percentage would follow the three source characters. Paint through
      // the viewport and cancel the advance so it doesn't add scroll width.
      before: {
        contentText: '',
        width: '100vw',
        height: '1px',
        margin: '0 -100vw 0.22lh 0',
        backgroundColor: new v.ThemeColor('editorGroup.border'),
      },
      dark: { before: { backgroundColor: '#686878' } },
      light: { before: { backgroundColor: '#a8afbd' } },
    }),
    blocks: win.createTextEditorDecorationType({
      isWholeLine: true,
      borderStyle: 'solid',
      borderWidth: '0 0 0 2px',
      dark: { backgroundColor: '#808ea316', borderColor: '#576c82' },
      light: { backgroundColor: '#62749310', borderColor: '#90a8bd' },
    }),
    bars: win.createTextEditorDecorationType({
      isWholeLine: true,
      dark: { backgroundColor: '#8db7d61b' },
      light: { backgroundColor: '#55789714' },
    }),
    indent: win.createTextEditorDecorationType({ before: { contentText: '', width: '0.9em' } }),
    inlineCode: win.createTextEditorDecorationType({
      borderRadius: '3px',
      dark: { backgroundColor: '#668fa430', color: '#9bd6cb' },
      light: { backgroundColor: '#6695ad24', color: '#196760' },
    }),
  }
  const decorations = Object.entries(native) as [keyof typeof native, v.TextEditorDecorationType][]
  const apply = (ed: v.TextEditor, layers: Layer[]) => {
    const previous = displayed.get(ed)
    if (!previous && !layers.length) return
    if (previous?.length === layers.length && layers.every((l, i) => previous[i] === l)) return
    ed.setDecorations(
      hide,
      layers.flatMap((l) => l.ranges),
    )
    ed.setDecorations(
      draw,
      layers.flatMap((l) => l.images),
    )
    for (const [kind, decoration] of decorations) {
      if (previous?.some((l) => l[kind]) || layers.some((l) => l[kind]))
        ed.setDecorations(
          decoration,
          layers.flatMap((l) => l[kind] ?? []),
        )
    }
    displayed.set(ed, layers)
  }
  function update(ed: v.TextEditor) {
    const doc = ed.document
    if (
      !eligible(doc) ||
      doc.isClosed ||
      !ws.getConfiguration('mdInplace', doc).get('enabled', true)
    ) {
      apply(ed, [])
      return
    }
    if (timers.has(doc)) return
    try {
      const model = modelFor(doc)
      const cfg = options(ed)
      const key = JSON.stringify(cfg)
      const layers: Layer[] = []
      for (const block of model.blocks) {
        if (active(block, ed.selections)) continue
        if (
          !ed.visibleRanges.some(
            (r) => r.start.line <= block.last + 30 && r.end.line >= block.first - 30,
          )
        )
          continue
        const layer = layerFor(block, model.lines, cfg, key)
        if (layer.images.length || layer.rules || layer.blocks || layer.inlineCode)
          layers.push(layer)
      }
      apply(ed, layers)
    } catch (error) {
      apply(ed, [])
      console.warn('Markdown In Place: render failed', error)
    }
  }
  const refresh = () => win.visibleTextEditors.forEach(update)
  function clearTimer(doc: v.TextDocument) {
    clearTimeout(timers.get(doc))
    timers.delete(doc)
  }
  context.subscriptions.push(
    hide,
    draw,
    ...Object.values(native),
    v.commands.registerCommand('mdInplace.toggle', async () => {
      const config = ws.getConfiguration('mdInplace', win.activeTextEditor?.document)
      const level = config.inspect<boolean>('enabled')
      const target =
        level?.workspaceFolderValue !== undefined
          ? v.ConfigurationTarget.WorkspaceFolder
          : level?.workspaceValue !== undefined
            ? v.ConfigurationTarget.Workspace
            : v.ConfigurationTarget.Global
      await config.update('enabled', !config.get('enabled', true), target)
    }),
    win.onDidChangeTextEditorSelection((e) => update(e.textEditor)),
    win.onDidChangeTextEditorOptions((e) => update(e.textEditor)),
    win.onDidChangeVisibleTextEditors(refresh),
    win.onDidChangeTextEditorVisibleRanges((e) => update(e.textEditor)),
    win.onDidChangeActiveColorTheme(refresh),
    ws.onDidChangeConfiguration((e) => {
      if (
        [
          'mdInplace',
          'editor.fontSize',
          'editor.lineHeight',
          'editor.fontFamily',
          'editor.tokenColorCustomizations',
        ].some((k) => e.affectsConfiguration(k))
      )
        refresh()
    }),
    ws.onDidChangeTextDocument(({ document: doc, contentChanges }) => {
      if (!eligible(doc) || !contentChanges.length) return
      clearTimer(doc)
      timers.set(
        doc,
        setTimeout(() => {
          timers.delete(doc)
          for (const ed of win.visibleTextEditors) if (ed.document === doc) update(ed)
        }, 70),
      )
    }),
    ws.onDidCloseTextDocument((doc) => {
      clearTimer(doc)
      models.delete(doc)
    }),
    {
      dispose() {
        for (const doc of timers.keys()) clearTimer(doc)
      },
    },
  )
  refresh()
}
