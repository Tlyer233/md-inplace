// The extension host computes glyph outlines locally. Documents cannot load
// packages, HTML, URLs or TeX files through this renderer.
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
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
const doc = mathjax.document('', {
  InputJax: new TeX({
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
    ],
    maxBuffer: 8192,
    maxMacros: 500,
  }),
  OutputJax: new SVG({ fontCache: 'none', internalSpeechTitles: false }),
})

interface Formula {
  box: string
  width: number
  height: number
  ascent: number
  paths: string
}
const cache = new Map<string, Formula | null>()
export function typeset(tex: string, display: boolean) {
  const key = (display ? 'D' : 'I') + tex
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
    const node = doc.convert(source, { display, em: 16, ex: 8, containerWidth: 1024 })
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
