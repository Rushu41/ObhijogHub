import { test, expect } from '@playwright/test'

test('reviewer can inspect and overturn a pending appeal', async ({ page }) => {
  let decided = false
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-reviewer-token', role: 'reviewer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/review/queue', route => route.fulfill({ json: { items: [], total: 0 } }))
  await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: decided ? [] : [{ id: 'appeal-1', complaint_id: 'OBH-FICTIONAL', case_id: 'case-1', status: 'pending', submitted_at: '2026-11-28T00:00:00Z', finding_status: 'active' }] } }))
  await page.route('**/api/v1/review/appeals/appeal-1', route => route.fulfill({ json: { id: 'appeal-1', complaint_id: 'OBH-FICTIONAL', case_id: 'case-1', status: 'pending', submitted_at: '2026-11-28T00:00:00Z', finding_status: 'active', statement: 'The fictional finding is mistaken.', finding_reason: 'Original fictional reviewer reason.' } }))
  await page.route('**/api/v1/review/appeals/appeal-1/decision', async route => {
    const body = route.request().postDataJSON()
    expect(body.outcome).toBe('overturned')
    expect(body.reason).toContain('independent review')
    decided = true
    await route.fulfill({ json: { status: 'overturned', findings_in_30_days: 0, account_reinstated: true } })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('reviewer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await expect(page.getByRole('heading', { name: 'Pending appeals' })).toBeVisible()
  await page.getByRole('button', { name: 'Review appeal' }).click()
  await expect(page.getByText('The fictional finding is mistaken.')).toBeVisible()
  await page.locator('#appeal-outcome').selectOption('overturned')
  await page.locator('#appeal-reason').fill('Overturned after independent review of the submitted evidence.')
  await page.getByRole('button', { name: 'Save appeal decision' }).click()
  await expect(page.getByRole('status').getByText('Appeal decision saved.')).toBeVisible()
  await expect(page.getByText('No appeals are waiting.')).toBeVisible()
})
