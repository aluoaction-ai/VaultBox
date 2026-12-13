const fs = require('node:fs')
const lock = require('../package-lock.json')
const bundled = new Set(['react','react-dom','scheduler','lucide-react','tailwindcss','electron','electron-builder','electron-vite','typescript','vite','vitest','@vitejs/plugin-react','@tailwindcss/vite'])
const blocks = [
  'VaultBox | Third-party notices',
  'The following projects remain under their own licenses. Original notices are reproduced below. See also LICENSE.electron.txt and LICENSES.chromium.html in the Windows distribution.',
  'Feather icons by Cole Bemis are credited in the Lucide license. Windows installer built with NSIS (Nullsoft and contributors, https://nsis.sourceforge.io/License).'
]
for (const [dir, entry] of Object.entries(lock.packages)) {
  if (!dir || (entry.dev && !bundled.has(dir.slice(13)))) continue
  const pkg = JSON.parse(fs.readFileSync(dir + '/package.json','utf8'))
  const files = fs.readdirSync(dir).filter(n => /^(license|notice|copying)([.].*)?$/i.test(n))
  if (!files.length || entry.version !== pkg.version) throw Error(dir)
  const author = typeof pkg.author === 'string' ? pkg.author : pkg.author?.name
  blocks.push('='.repeat(70), [pkg.name+' '+pkg.version+' | '+entry.license,author,pkg.homepage || 'https://www.npmjs.com/package/'+pkg.name].filter(Boolean).join('\n'))
  for (const file of files) blocks.push(fs.readFileSync(dir+'/'+file,'utf8').trim())
}
fs.writeFileSync('THIRD_PARTY_NOTICES.txt',blocks.join('\n\n').replace(/\r\n/g,'\n')+'\n')
