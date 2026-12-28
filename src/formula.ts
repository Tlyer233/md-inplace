// The extension host computes glyph outlines locally. Documents cannot load
// packages, HTML, URLs or TeX files through this renderer.
import { mathjax } from 'mathjax-full/js/mathjax.js'
import type { MmlNode } from 'mathjax-full/js/core/MmlTree/MmlNode.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import type ParseOptions from 'mathjax-full/js/input/tex/ParseOptions.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { SVGWrapperFactory } from 'mathjax-full/js/output/svg/WrapperFactory.js'
import { SVGmenclose } from 'mathjax-full/js/output/svg/Wrappers/menclose.js'
import type { BBox } from 'mathjax-full/js/util/BBox.js'
import { length2em } from 'mathjax-full/js/util/lengths.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'
import 'mathjax-full/js/input/tex/amscd/AmsCdConfiguration.js'
import 'mathjax-full/js/input/tex/bbox/BboxConfiguration.js'
import 'mathjax-full/js/input/tex/boldsymbol/BoldsymbolConfiguration.js'
import 'mathjax-full/js/input/tex/braket/BraketConfiguration.js'
import 'mathjax-full/js/input/tex/cancel/CancelConfiguration.js'
import 'mathjax-full/js/input/tex/cases/CasesConfiguration.js'
import 'mathjax-full/js/input/tex/centernot/CenternotConfiguration.js'
import 'mathjax-full/js/input/tex/color/ColorConfiguration.js'
import 'mathjax-full/js/input/tex/colortbl/ColortblConfiguration.js'
import 'mathjax-full/js/input/tex/configmacros/ConfigMacrosConfiguration.js'
import 'mathjax-full/js/input/tex/empheq/EmpheqConfiguration.js'
import 'mathjax-full/js/input/tex/enclose/EncloseConfiguration.js'
import 'mathjax-full/js/input/tex/extpfeil/ExtpfeilConfiguration.js'
import 'mathjax-full/js/input/tex/gensymb/GensymbConfiguration.js'
import 'mathjax-full/js/input/tex/mathtools/MathtoolsConfiguration.js'
import 'mathjax-full/js/input/tex/mhchem/MhchemConfiguration.js'
import 'mathjax-full/js/input/tex/physics/PhysicsConfiguration.js'
import 'mathjax-full/js/input/tex/textcomp/TextcompConfiguration.js'
import 'mathjax-full/js/input/tex/textmacros/TextMacrosConfiguration.js'
import 'mathjax-full/js/input/tex/upgreek/UpgreekConfiguration.js'
import 'mathjax-full/js/input/tex/verb/VerbConfiguration.js'

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)

// MathJax's \boxed forces display style, even in a sentence. Keep the
// inline style and let the layout engine shrink just the frame and its
// contents, so a fraction in the box can't shrink the rest of the sum.
class InlineBox extends SVGmenclose<unknown, unknown, unknown> {
  protected computeBBox(box: BBox, recompute = false) {
    super.computeBBox(box, recompute)
    if (this.node.attributes.get('notation') === 'box' && box.h + box.d > 1.6) {
      box.rscale = Math.min(box.rscale, 1.6 / (box.h + box.d))
    }
  }
}

// Run after inherited styles (-5) but before limit placement (-4) and
// delimiter sizing. A multi-row layout, not a newline in the source,
// triggers compact fractions, including \dfrac and any result beside a brace.
function compactEquations({ data }: { data: ParseOptions }) {
  const arrays = (data.root.findNodes('mtable') as MmlNode[]).filter((t) => t.childNodes.length > 1)
  if (!arrays.length) return
  for (const table of arrays) {
    // Preserve tighter manual breaks. MathJax can store one gap per row.
    const spacing = String(table.attributes.get('rowspacing')).split(/\s+/)
    table.attributes.set(
      'rowspacing',
      spacing.map((s) => (length2em(s) > 0.16 ? '0.16em' : s)).join(' '),
    )
  }
  for (const fraction of data.root.findNodes('mfrac') as MmlNode[]) {
    if (!fraction.attributes.get('displaystyle') || fraction.getProperty('withDelims')) continue
    fraction.setInheritedAttributes({}, false, 0, false)
  }
}

function mathDocument(compact: boolean) {
  const wrapperFactory = new SVGWrapperFactory()
  if (compact) wrapperFactory.setNodeClass('menclose', InlineBox)
  const input = new TeX({
    packages: [
      'base',
      'ams',
      'amscd',
      'bbox',
      'boldsymbol',
      'braket',
      'cancel',
      'cases',
      'centernot',
      'color',
      'colortbl',
      'empheq',
      'enclose',
      'extpfeil',
      'gensymb',
      'mathtools',
      'mhchem',
      'physics',
      'textcomp',
      'textmacros',
      'upgreek',
      'verb',
      ...(compact ? ['configmacros'] : []),
    ],
    ...(compact && { macros: { boxed: ['\\mathord{\\enclose{box}[data-padding=.1em]{#1}}', 1] } }),
    maxBuffer: 8192,
    maxMacros: 500,
  })
  input.postFilters.add(compactEquations, -4.5)
  return mathjax.document('', {
    InputJax: input,
    OutputJax: new SVG({ fontCache: 'none', internalSpeechTitles: false, wrapperFactory }),
  })
}
const doc = mathDocument(false)
let inlineDoc: typeof doc | undefined

interface Formula {
  box: string
  width: number
  height: number
  ascent: number
  paths: string
}
const cache = new Map<string, Formula | null>()
export function typeset(tex: string, display: boolean, prose = false) {
  const compact = prose && !display && /\\(?:box(?:ed)?|fbox)(?![a-zA-Z])/.test(tex)
  const key = (display ? 'D' : compact ? 'P' : 'I') + tex
  if (cache.has(key)) return cache.get(key)
  if (
    !tex ||
    tex.length > 4096 ||
    /\\(?:def|gdef|edef|xdef|let|require|href|url|includegraphics|class|style|cssId|newcommand|renewcommand|newenvironment|label|tag|unicode)\b/.test(
      tex,
    )
  )
    return
  let result: Formula | null = null
  try {
    // Accept the informal braced \box alias as well as AMS \boxed.
    const source = tex
      .replace(/(?<!\\)\\box(?=\s*\{)/g, '\\boxed')
      .replace(/(?<!\\)\\bm\b/g, '\\boldsymbol')
    const renderer = compact ? (inlineDoc ??= mathDocument(true)) : doc
    const node = renderer.convert(source, { display, em: 16, ex: 8, containerWidth: 1024 })
    const svg = adaptor.firstChild(node)
    if (svg && 'attributes' in svg) {
      const box = adaptor.getAttribute(svg, 'viewBox')
      const [, top, width, height] = box.split(' ').map(Number)
      const paths = adaptor.innerHTML(svg)
      if (
        width > 0 &&
        height > 0 &&
        paths.length < 180000 &&
        !/data-mjx-error|merror|<(?:script|style|image|foreignObject|a)\b|(?:href|on\w+)\s*=|url\s*\(|@import/i.test(
          paths,
        )
      )
        result = { box, width, height, ascent: -top, paths }
    }
  } catch {
    /* Invalid or incomplete TeX stays editable. */
  }
  if (cache.size >= 128) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
  return result
}
