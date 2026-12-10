import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { defineConfig, type Plugin } from 'vite'

const EXTENSION_CAPTURE_FILES: readonly [string, string][] = [
  ['data/lexicon.json', 'assets/capture/lexicon.json'],
  ['data/text-model/model.json', 'assets/capture/text-model/model.json'],
  ['data/text-model/model.bin', 'assets/capture/text-model/model.bin'],
  ['data/face/blazeface.json', 'assets/capture/face/blazeface.json'],
  ['data/face/blazeface.bin', 'assets/capture/face/blazeface.bin'],
  ['lib/face.js', 'assets/capture/face.js'],
  ['lib/face-worker.js', 'assets/capture/face-worker.js'],
  ['lib/detector.js', 'assets/capture/detector.js'],
  ['lib/text-model.js', 'assets/capture/text-model.js'],
  ['vendor/tesseract/tesseract.min.js', 'assets/capture/tesseract/tesseract.min.js'],
  ['vendor/tesseract/worker.min.js', 'assets/capture/tesseract/worker.min.js'],
  ['vendor/tesseract/core/tesseract-core-simd-lstm.wasm.js', 'assets/capture/tesseract/core/tesseract-core-simd-lstm.wasm.js'],
  ['vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js', 'assets/capture/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js'],
  ['vendor/tesseract/lang/ben.traineddata', 'assets/capture/tesseract/lang/ben.traineddata'],
  ['vendor/tesseract/lang/eng.traineddata', 'assets/capture/tesseract/lang/eng.traineddata'],
]

function contentTypeFor(file: string): string {
  if (file.endsWith('.js')) return 'application/javascript; charset=utf-8'
  if (file.endsWith('.json')) return 'application/json; charset=utf-8'
  return 'application/octet-stream'
}

function captureAssetsPlugin(): Plugin {
  const extRoot = resolve(__dirname, '../extension')
  const mapByUrl = new Map(EXTENSION_CAPTURE_FILES.map(([src, dst]) => ['/' + dst, resolve(extRoot, src)]))

  return {
    name: 'standalone-capture-assets',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const pathname = (req.url || '').split('?')[0]
        const source = mapByUrl.get(pathname)
        if (!source || !existsSync(source)) return next()
        res.setHeader('Content-Type', contentTypeFor(pathname))
        res.end(readFileSync(source))
      })
    },
    generateBundle() {
      if (!existsSync(extRoot)) return
      for (const [src, dst] of EXTENSION_CAPTURE_FILES) {
        const full = resolve(extRoot, src)
        if (!existsSync(full)) continue
        this.emitFile({ type: 'asset', fileName: dst, source: readFileSync(full) })
      }
    },
  }
}

export default defineConfig({
  server: { host: '127.0.0.1', port: 5173 },
  plugins: [
    captureAssetsPlugin(),
    {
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
    },
  ],
})
