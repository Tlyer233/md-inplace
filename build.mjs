import { build } from 'esbuild'
import { readFile, writeFile, readdir } from 'node:fs/promises'

const result = await build({
  entryPoints: ['src/extension.ts'],
  bundle: true,
  minify: true,
  metafile: true,
  platform: 'node',
  format: 'cjs',
  target: 'es2022',
  external: ['vscode'],
  outfile: 'dist/extension.js',
  legalComments: 'eof',
})
const packages = new Set()
for (const path of Object.keys(result.metafile.inputs)) {
  const pkg = path.match(/^node_modules\/(?:@[^/]+\/)?[^/]+/)
  if (pkg) packages.add(pkg[0])
}
let notices = ''
for (const root of [...packages].sort()) {
  const { name, version, license } = JSON.parse(await readFile(root + '/package.json', 'utf8'))
  const names = await readdir(root)
  const files = names.filter((n) => /^(?:licen[cs]e|notice)(?:[-.].*)?$/i.test(n))
  if (!files.length) throw Error('Missing license for ' + name)
  notices += name + ' ' + version + ' (' + license + ')\n'
  for (const f of files) notices += (await readFile(root + '/' + f, 'utf8')) + '\n'
  notices += '\n'
}
await writeFile('dist/ThirdPartyNotices.txt', notices.trimEnd() + '\n')
await build({
  entryPoints: ['src/markdown.ts', 'src/render.ts'],
  outdir: '.test',
  format: 'cjs',
  platform: 'node',
  bundle: true,
})
