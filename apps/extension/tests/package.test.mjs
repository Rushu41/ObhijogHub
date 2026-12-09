import { test } from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = path => readFileSync(new URL(path, root), 'utf8')
const manifest = JSON.parse(read('manifest.json'))

test('the extension asks for activeTab, scripting and storage only, with no host access', () => {
  assert.equal(manifest.manifest_version, 3)
  assert.equal(manifest.minimum_chrome_version, '120')
  assert.deepEqual([...manifest.permissions].sort(), ['activeTab', 'scripting', 'storage'])
  for (const key of ['host_permissions', 'optional_permissions', 'optional_host_permissions', 'content_scripts', 'web_accessible_resources']) {
    assert.equal(manifest[key], undefined, key)
  }
})

test('extension pages cannot reach the network or run remote code', () => {
  const csp = manifest.content_security_policy.extension_pages
  assert.match(csp, /connect-src 'self';/)
  assert.match(csp, /script-src 'self' 'wasm-unsafe-eval';/)
  assert.doesNotMatch(csp, /https?:|\*/)
  for (const file of ['popup.html', 'review.html']) {
    const html = read(file)
    assert.doesNotMatch(html, /<script[^>]+src="https?:/i, file)
    assert.doesNotMatch(html, /<script>(?!<\/script>)/i, file)
    assert.doesNotMatch(html, /\son[a-z]+="/i, file)
  }
  for (const file of ['background.js', 'popup.js', 'review.js', ...readdirSync(new URL('lib/', root)).map(f => 'lib/' + f)]) {
    assert.doesNotMatch(read(file), /\bfetch\((?!chrome\.runtime\.getURL)|XMLHttpRequest|WebSocket|sendBeacon|https?:\/\/(?!localhost|127\.0\.0\.1|web-sigma-six-yaayevjq50\.vercel\.app)/, file)
  }
})

test('the web app origins that may claim a capture are the known ones', () => {
  assert.deepEqual(manifest.externally_connectable.matches, ['https://web-sigma-six-yaayevjq50.vercel.app/*', 'http://localhost/*', 'http://127.0.0.1/*'])
})

test('every file the manifest and pages refer to exists', () => {
  const files = [manifest.background.service_worker, manifest.action.default_popup, ...Object.values(manifest.icons), ...Object.values(manifest.action.default_icon)]
  for (const html of ['popup.html', 'review.html']) for (const [, ref] of read(html).matchAll(/(?:src|href)="([^"#:]+)"/g)) files.push(ref)
  for (const file of files) assert.ok(existsSync(new URL(file, root)), file)
  for (const lang of ['bn', 'en']) assert.ok(existsSync(new URL(`_locales/${lang}/messages.json`, root)))
})

test('bundled OCR files match their recorded hashes', () => {
  const sums = read('vendor/tesseract/SHA256SUMS').trim().split('\n').map(line => line.split(/\s+/))
  assert.equal(sums.length, 6)
  for (const [hash, file] of sums) {
    const actual = createHash('sha256').update(readFileSync(new URL('vendor/tesseract/' + file, root))).digest('hex')
    assert.equal(actual, hash, file)
  }
})

test('bundled face model files match their recorded hashes', () => {
  const sums = read('data/face/SHA256SUMS').trim().split('\n').map(line => line.split(/\s+/))
  assert.equal(sums.length, 2)
  for (const [hash, file] of sums) {
    const actual = createHash('sha256').update(readFileSync(new URL('data/face/' + file, root))).digest('hex')
    assert.equal(actual, hash, file)
  }
})

test('all interface text exists in Bangla and English', () => {
  const bn = JSON.parse(read('i18n/bn.json'))
  const en = JSON.parse(read('i18n/en.json'))
  assert.deepEqual(Object.keys(bn).sort(), Object.keys(en).sort())
  for (const [key, value] of Object.entries({ ...bn, ...en })) assert.ok(value.trim(), key)
  const used = new Set()
  for (const file of ['popup.html', 'review.html']) for (const [, key] of read(file).matchAll(/data-i18n(?:-label)?="([^"]+)"/g)) used.add(key)
  for (const file of ['popup.js', 'review.js']) for (const [, key] of read(file).matchAll(/\bt\('([a-zA-Z]+)'/g)) used.add(key)
  for (const [, key] of read('review.js').matchAll(/(?:setStatus|text: t)\('([a-zA-Z]+)'/g)) used.add(key)
  for (const [, keys] of read('review.js').matchAll(/t\(\{([^}]+)\}\[/g)) for (const [, key] of keys.matchAll(/'([a-zA-Z]+)'(?!:)/g)) used.add(key)
  for (const key of used) assert.ok(key in bn, `missing text for ${key}`)
})
