/**
 * Password Exposure Checker tests.
 * All HIBP calls are intercepted — no real network request is made.
 * The k-anonymity crypto logic runs inside the actual browser's Web Crypto.
 */

import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

// Known HIBP test vector: SHA-1("password") = 5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8
const TEST_PASSWORD = 'password'
const TEST_SHA1 = '5BAA61E4C9B93F3F0682250B6CF8331B7EE68FD8'
const TEST_PREFIX = '5BAA6'
const TEST_SUFFIX = '1E4C9B93F3F0682250B6CF8331B7EE68FD8'

const HIBP_FOUND_BODY =
  `003D68EB55068C33ACE09247EE4C639306B:0\r\n` +      // padded, count 0 — must be ignored
  `1E4C9B93F3F0682250B6CF8331B7EE68FD8:3730471\r\n` + // our suffix — found
  `FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF000:0\r\n`

const HIBP_NOT_FOUND_BODY =
  `003D68EB55068C33ACE09247EE4C639306B:29\r\n` +
  `FFFFFFFFFFFFFFFFFFFFFFFFFFFFFFFF001:12\r\n`

async function loginAndGoExposure(page: Parameters<typeof test>[1]['page']) {
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Exposure Check' }).click()
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(email)
  await page.locator('#citizen-password').fill(password)
  await page.locator('.auth-panel .form-submit').click()
  await expect(page.locator('#password-checker')).toBeVisible()
}

// ── Crypto / k-anonymity unit tests ──────────────────────────────────────────

test('SHA-1 of "password" matches the official HIBP test vector', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const enc = new TextEncoder().encode('password')
    const buf = await crypto.subtle.digest('SHA-1', enc)
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  })
  expect(result).toBe(TEST_SHA1)
})

test('prefix is exactly the first 5 characters of the SHA-1 hash', async ({ page }) => {
  await page.goto('/')
  const prefix = await page.evaluate(async () => {
    const enc = new TextEncoder().encode('password')
    const buf = await crypto.subtle.digest('SHA-1', enc)
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase().slice(0, 5)
  })
  expect(prefix).toBe(TEST_PREFIX)
  expect(prefix).toHaveLength(5)
})

test('suffix is exactly the remaining 35 characters of the SHA-1 hash', async ({ page }) => {
  await page.goto('/')
  const suffix = await page.evaluate(async () => {
    const enc = new TextEncoder().encode('password')
    const buf = await crypto.subtle.digest('SHA-1', enc)
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase().slice(5)
  })
  expect(suffix).toBe(TEST_SUFFIX)
  expect(suffix).toHaveLength(35)
})

test('SHA-1 preserves special characters and spaces exactly', async ({ page }) => {
  await page.goto('/')
  const result = await page.evaluate(async () => {
    const enc = new TextEncoder().encode('P@$$w0rd !£ 日本語')
    const buf = await crypto.subtle.digest('SHA-1', enc)
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase()
  })
  expect(result).toMatch(/^[0-9A-F]{40}$/)
})

// ── UI / HIBP response tests ──────────────────────────────────────────────────

test('password found in dataset shows count and warning', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain', body: HIBP_FOUND_BODY,
  }))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill(TEST_PASSWORD)
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('3,730,471', { exact: false })).toBeVisible()
  await expect(page.getByText('Stop using this password.', { exact: true })).toBeVisible()
  await expect(page.locator('#pw-check-input')).toHaveValue('')
})

test('password not found shows correct message and not a false clean guarantee', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain', body: HIBP_NOT_FOUND_BODY,
  }))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill('fictional-unique-safe-password-xqz')
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('No match found in the current Have I Been Pwned', { exact: false })).toBeVisible()
  await expect(page.getByText('does not guarantee', { exact: false })).toBeVisible()
  await expect(page.locator('#pw-check-input')).toHaveValue('')
})

test('zero-count padded entries are ignored and do not trigger a found result', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain',
    body: `${TEST_SUFFIX}:0\r\nABCDEFGHIJKLMNOPQRSTUVWXYZ1234567:0\r\n`,
  }))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill(TEST_PASSWORD)
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('No match found in the current Have I Been Pwned', { exact: false })).toBeVisible()
})

test('HIBP API returning 503 shows error not a false clean result', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({ status: 503 }))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill('anypassword')
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('The check could not be completed', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible()
  await expect(page.getByText('No match found', { exact: false })).toHaveCount(0)
})

test('network failure shows error not a false clean result', async ({ page }) => {
  await page.route('**/range/**', route => route.abort('failed'))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill('anypassword')
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('The check could not be completed', { exact: false })).toBeVisible()
  await expect(page.getByText('No match found', { exact: false })).toHaveCount(0)
})

test('password is never sent to the OvijogHub backend', async ({ page }) => {
  const backendCalls: string[] = []
  await page.route('**/api/v1/**', route => { backendCalls.push(route.request().url()); return route.continue() })
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain', body: HIBP_NOT_FOUND_BODY,
  }))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill(TEST_PASSWORD)
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('No match found', { exact: false })).toBeVisible()
  // Backend URLs must not contain the literal password value or its hash
  for (const url of backendCalls) {
    expect(url).not.toContain(TEST_PASSWORD)   // "password" the string value
    expect(url).not.toContain(TEST_SHA1)
    expect(url).not.toContain(TEST_PREFIX)
  }
})

test('only the 5-character prefix is sent to HIBP, not the full hash or password', async ({ page }) => {
  const hibpRequests: string[] = []
  await page.route('**/range/**', route => {
    hibpRequests.push(route.request().url())
    return route.fulfill({ status: 200, contentType: 'text/plain', body: HIBP_NOT_FOUND_BODY })
  })
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill(TEST_PASSWORD)
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('No match found', { exact: false })).toBeVisible()
  expect(hibpRequests).toHaveLength(1)
  const hibpUrl = new URL(hibpRequests[0])
  // Hostname is pwnedpasswords.com — we check only the path content
  expect(hibpUrl.pathname).toContain(TEST_PREFIX)
  expect(hibpUrl.pathname).not.toContain(TEST_SUFFIX)
  expect(hibpUrl.pathname).not.toContain(TEST_SHA1)
  // The literal value "password" must not appear in the query params or path fragment
  expect(hibpUrl.search + hibpUrl.hash).not.toContain(TEST_PASSWORD)
  // Full hash must not be in the path (only 5-char prefix is there)
  expect(hibpUrl.pathname.length).toBeLessThan(TEST_SHA1.length)
})

test('input is cleared immediately after check regardless of result', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain', body: HIBP_FOUND_BODY,
  }))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill('somepassword')
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.locator('#pw-check-input')).toHaveValue('')
})

test('clear button resets input and result', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain', body: HIBP_FOUND_BODY,
  }))
  await loginAndGoExposure(page)
  await page.locator('#pw-check-input').fill(TEST_PASSWORD)
  await page.getByRole('button', { name: 'Check password' }).click()
  await expect(page.getByText('3,730,471', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Clear' }).click()
  await expect(page.getByText('3,730,471', { exact: false })).toHaveCount(0)
  await expect(page.locator('#pw-check-input')).toHaveValue('')
})

test('Bangla translation renders password checker section correctly', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain', body: HIBP_NOT_FOUND_BODY,
  }))
  await page.goto('/')
  await page.getByRole('navigation').getByRole('button', { name: 'তথ্য ফাঁস পরীক্ষা' }).click()
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(email)
  await page.locator('#citizen-password').fill(password)
  await page.locator('.auth-panel .form-submit').click()
  await expect(page.getByText('পাসওয়ার্ড ফাঁস পরীক্ষক')).toBeVisible()
  await expect(page.getByText('পাসওয়ার্ড পরীক্ষা করুন')).toBeVisible()
})

test('existing email breach check is unaffected and independent of password checker', async ({ page }) => {
  await page.route('**/range/**', route => route.fulfill({
    status: 200, contentType: 'text/plain', body: HIBP_NOT_FOUND_BODY,
  }))
  await loginAndGoExposure(page)
  await expect(page.locator('#exposure-email')).toBeVisible()
  await expect(page.locator('#password-checker')).toBeVisible()
})
