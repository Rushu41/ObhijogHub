import { test } from 'node:test'
import assert from 'node:assert/strict'

globalThis.chrome = { runtime: { getURL: path => path } }
const { groupLines } = await import('../lib/ocr.js')
const line = (y, x = 10, h = 30, text = 't') => ({ text, confidence: 90, x0: x, y0: y, x1: x + 300, y1: y + h })

test('OCR lines far apart stay separate messages; wrapped lines stay together', () => {
  assert.equal(groupLines([line(0), line(80), line(160)]).length, 3)
  assert.equal(groupLines([line(0), line(36), line(120)]).length, 2)
  assert.equal(groupLines([line(0), line(36, 200)]).length, 2)
})
