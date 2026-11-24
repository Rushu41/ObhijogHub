import { defineConfig } from '@playwright/test'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const origin = 'http://127.0.0.1:5179'
const api = 'http://127.0.0.1:8019'
const python = process.env.E2E_PYTHON || 'python'

export default defineConfig({
  testDir: './e2e',
  workers: 1,
  timeout: 90_000,
  outputDir: process.env.E2E_OUTPUT || join(tmpdir(), 'obhijoghub-citizen-browser-results'),
  use: {
    baseURL: origin,
    channel: process.env.E2E_BROWSER_CHANNEL || undefined,
    serviceWorkers: 'block',
    viewport: { width: 1280, height: 900 },
  },
  webServer: [
    { command: `"${python}" e2e/serve_api.py`, url: api + '/api/v1/health', timeout: 90_000 },
    { command: 'node e2e/serve_web.mjs', url: origin, env: { VITE_API_URL: api } },
  ],
})
