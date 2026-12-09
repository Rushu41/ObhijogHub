import { test, expect } from '@playwright/test'
import { randomUUID } from 'node:crypto'

test('guest is redirected to citizen login and returns to exposure check after signing in', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Exposure Check' }).click()
  // Guests land on the citizen auth screen, not the exposure module.
  await expect(page.locator('.auth-panel')).toBeVisible()
  await expect(page.locator('#exposure-email')).toHaveCount(0)

  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(email)
  await page.locator('#citizen-password').fill(password)
  await page.locator('.auth-panel .form-submit').click()

  await expect(page.locator('#exposure-email')).toBeVisible()
  expect(page.url()).toContain('#exposure')
})

test('email breach check requires confirmation and reports a disabled provider honestly', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Exposure Check' }).click()
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(email)
  await page.locator('#citizen-password').fill(password)
  await page.locator('.auth-panel .form-submit').click()

  await page.locator('#exposure-email').fill('someone@example.test')
  await page.getByRole('button', { name: 'Check exposure' }).click()
  await expect(page.getByText('Check the confirmation box above before continuing.')).toBeVisible()

  await page.getByLabel(/confirm that this email address belongs to me/i).check()
  await page.getByRole('button', { name: 'Check exposure' }).click()
  // The e2e harness disables the real provider; the UI must show a real
  // service error rather than a false "no breach" result.
  await expect(page.getByText('The breach provider is temporarily unavailable', { exact: false })).toBeVisible()
  await expect(page.getByText('No matching exposure was found', { exact: false })).toHaveCount(0)
})

test('monitoring enable is restricted to the signed-in account email', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Exposure Check' }).click()
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(email)
  await page.locator('#citizen-password').fill(password)
  await page.locator('.auth-panel .form-submit').click()

  await expect(page.getByRole('button', { name: 'Enable monitoring' })).toBeVisible()
  await page.getByRole('button', { name: 'Enable monitoring' }).click()
  await expect(page.getByText(email)).toBeVisible()
  await expect(page.getByText('Continuous monitoring is not yet authorized', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Delete' })).toBeVisible()
})

test('domain registration shows a one-time DNS token and blocks an unverified dashboard', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Exposure Check' }).click()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(randomUUID() + '@example.test')
  await page.locator('#citizen-password').fill(randomUUID())
  await page.locator('.auth-panel .form-submit').click()

  await page.locator('#exposure-domain').fill('fictional-domain-example.test')
  await page.getByRole('button', { name: 'Register domain' }).click()
  await expect(page.getByText('ovijoghub-verification=', { exact: false })).toBeVisible()
  await expect(page.getByText('fictional-domain-example.test')).toBeVisible()
  await page.getByRole('button', { name: 'Verify', exact: true }).click()
  await expect(page.getByText('The DNS record was not found yet', { exact: false })).toBeVisible()
})
