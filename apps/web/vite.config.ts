import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

export default defineConfig({
  server: { host: '127.0.0.1', port: 5173 },
  plugins: [{
    name: 'public-shell-cache',
    apply: 'build',
    generateBundle(_, bundle) {
      const assets = Object.values(bundle)
        .filter(file => file.type === 'chunk' ? file.isEntry : file.fileName.endsWith('.css'))
        .map(file => '/' + file.fileName)
      const template = readFileSync(new URL('./public/sw.js', import.meta.url), 'utf8')
      this.emitFile({
        type: 'asset',
        fileName: 'sw.js',
        source: template.replace('/* public build assets */ []', JSON.stringify(assets)),
      })
    },
  }],
})
