// The extension host computes glyph outlines locally. Documents cannot load
// packages, HTML, URLs or TeX files through this renderer.
import { mathjax } from 'mathjax-full/js/mathjax.js'
import { TeX } from 'mathjax-full/js/input/tex.js'
import { SVG } from 'mathjax-full/js/output/svg.js'
import { liteAdaptor } from 'mathjax-full/js/adaptors/liteAdaptor.js'
import { RegisterHTMLHandler } from 'mathjax-full/js/handlers/html.js'
import 'mathjax-full/js/input/tex/ams/AmsConfiguration.js'

const adaptor = liteAdaptor()
RegisterHTMLHandler(adaptor)
const doc = mathjax.document('', {
  InputJax: new TeX({ packages: ['base', 'ams'], maxBuffer: 8192, maxMacros: 500 }),
  OutputJax: new SVG({ fontCache: 'none', internalSpeechTitles: false }),
})

interface Formula {
  box: string
  width: number
  height: number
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
    const node = doc.convert(tex, { display, em: 16, ex: 8, containerWidth: 1024 })
    const svg = adaptor.firstChild(node)
    if (svg && 'attributes' in svg) {
      const box = adaptor.getAttribute(svg, 'viewBox')
      const [, , width, height] = box.split(' ').map(Number)
      const paths = adaptor.innerHTML(svg)
      if (
        width > 0 &&
        height > 0 &&
        paths.length < 180000 &&
        !/data-mjx-error|merror|<(?:script|image|foreignObject|a)\b|(?:href|onload)=/i.test(paths)
      )
        result = { box, width, height, paths }
    }
  } catch {
    /* Invalid or incomplete TeX stays editable. */
  }
  if (cache.size >= 128) cache.delete(cache.keys().next().value!)
  cache.set(key, result)
  return result
}
