import { test } from 'node:test'
import assert from 'node:assert/strict'
import { deflateSync } from 'node:zlib'
import { addTextChunk, CAPTURE_KEYWORD, checkClaim, contextFor, crc32, isProfileLink, normaliseTarget, PRODUCTION_ORIGIN, readTextChunk, sha256Hex } from '../lib/evidence.js'

function tinyPng() {
  const chunk = (type, data) => {
    const out = Buffer.alloc(12 + data.length)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'latin1')
    data.copy(out, 8)
    out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(1, 0); header.writeUInt32BE(1, 4); header[8] = 8; header[9] = 2
  return new Uint8Array(Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(Buffer.from([0, 255, 0, 0]))), chunk('IEND', Buffer.alloc(0))]))
}

test('context takes the messages around each flagged one', () => {
  const order = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h']
  assert.deepEqual(contextFor(order, ['d'], 4), ['b', 'c', 'e', 'f'])
  assert.deepEqual(contextFor(order, ['d'], 3), ['b', 'c', 'e'])
  assert.deepEqual(contextFor(order, ['d'], 5), ['a', 'b', 'c', 'e', 'f'])
  assert.deepEqual(contextFor(order, ['a'], 4), ['b', 'c', 'd', 'e'])
  assert.deepEqual(contextFor(order, ['h'], 3), ['e', 'f', 'g'])
  assert.deepEqual(contextFor(order, ['c', 'd'], 4), ['a', 'b', 'e', 'f'])
  assert.deepEqual(contextFor(['a', 'b'], ['a'], 5), ['b'])
  assert.deepEqual(contextFor(order, [], 4), [])
})

test('captured text is sealed inside the PNG and read back unchanged', async () => {
  const png = tinyPng()
  const text = JSON.stringify({ messages: [{ text: 'তোকে মেরে ফেলব' }] })
  const sealed = addTextChunk(png, CAPTURE_KEYWORD, text)
  assert.equal(readTextChunk(sealed, CAPTURE_KEYWORD), text)
  assert.equal(readTextChunk(png, CAPTURE_KEYWORD), null)
  assert.deepEqual([...sealed.subarray(sealed.length - 12)], [...png.subarray(png.length - 12)])
  assert.notEqual(await sha256Hex(sealed), await sha256Hex(png))
  assert.throws(() => addTextChunk(new Uint8Array([1, 2, 3]), 'x', 'y'))
})

test('crc32 matches the PNG specification', () => {
  assert.equal(crc32(new TextEncoder().encode('IEND')), 0xae426082)
})

test('only the production web app or a local development address can receive a capture', () => {
  assert.equal(normaliseTarget(PRODUCTION_ORIGIN + '/anything'), PRODUCTION_ORIGIN)
  assert.equal(normaliseTarget('http://localhost:5173'), 'http://localhost:5173')
  assert.equal(normaliseTarget('http://127.0.0.1:5179/'), 'http://127.0.0.1:5179')
  for (const bad of ['https://evil.example', 'http://localhost', 'http://localhost.evil.example:80', 'https://web-sigma-six-yaayevjq50.vercel.app.evil.example', 'javascript:alert(1)', 'nonsense']) {
    assert.equal(normaliseTarget(bad), null, bad)
  }
})

test('a transfer is claimed once, in time, by the tab and origin it was opened for', () => {
  const id = 'A'.repeat(43)
  const record = { target_origin: 'http://127.0.0.1:5179', tab_id: 7, expires_at: 1000 }
  const message = { type: 'obhijoghub.claim', id }
  const sender = { origin: 'http://127.0.0.1:5179', tab: { id: 7 } }
  assert.equal(checkClaim(record, message, sender, 500), null)
  assert.equal(checkClaim(record, message, sender, 1001), 'expired')
  assert.equal(checkClaim(null, message, sender, 500), 'not_found')
  assert.equal(checkClaim(record, message, { ...sender, origin: 'http://localhost:5179' }, 500), 'wrong_origin')
  assert.equal(checkClaim(record, message, { ...sender, tab: { id: 8 } }, 500), 'wrong_tab')
  assert.equal(checkClaim(record, { ...message, id: 'short' }, sender, 500), 'bad_request')
  assert.equal(checkClaim(record, { type: 'other', id }, sender, 500), 'bad_request')
})

test('profile links skip posts, photos and hashtags', () => {
  assert.ok(isProfileLink('https://www.facebook.com/some.person', 'https://www.facebook.com/x'))
  assert.ok(isProfileLink('/profile.php?id=1', 'https://www.facebook.com/'))
  assert.ok(!isProfileLink('https://www.facebook.com/hashtag/x', 'https://www.facebook.com/'))
  assert.ok(!isProfileLink('javascript:void(0)', 'https://example.com/'))
  assert.ok(!isProfileLink('https://example.com/', 'https://example.com/'))
})
