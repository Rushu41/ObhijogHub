import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { build, preview } from 'vite'

const outDir = await mkdtemp(join(tmpdir(), 'obhijoghub-web-build-'))
await build({ build: { outDir }, logLevel: 'warn' })
await preview({ build: { outDir }, preview: { host: '127.0.0.1', port: 5179, strictPort: true } })
