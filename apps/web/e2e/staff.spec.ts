import { test, expect } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { readFileSync, unlinkSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

test('reviewer can inspect and overturn a pending appeal', async ({ page }) => {
  let decided = false
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-reviewer-token', role: 'reviewer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/review/queue?*', route => route.fulfill({ json: { items: [], total: 0 } }))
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

test('administrator can update a support entry and see the saved value', async ({ page }) => {
  let phone = '100'
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-admin-token', role: 'administrator', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/admin/units?*', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/admin/audit?*', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/admin/analytics', route => route.fulfill({ json: { status: {}, severity: {} } }))
  await page.route('**/api/v1/admin/review-response-targets', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/staff/users?*', route => route.fulfill({ json: { items: [{ id: 'admin-1', email: 'admin@example.test', role: 'administrator', active: true, unit_id: null }] } }))
  await page.route('**/api/v1/support/directory', route => route.fulfill({ json: { items: [{ code: 'support-demo', name_en: 'Fictional help', name_bn: 'à¦•à¦¾à¦²à§à¦ªà¦¨à¦¿à¦• à¦¸à¦¹à¦¾à§Ÿà¦¤à¦¾', phone, url: null, source_url: 'https://example.test/source', last_verified_at: '2026-11-28T00:00:00Z' }] } }))
  await page.route('**/api/v1/admin/support/support-demo', async route => {
    expect(route.request().method()).toBe('PUT')
    const body = route.request().postDataJSON()
    expect(body.source_url).toBe('https://example.test/source')
    expect(body.active).toBe(true)
    phone = body.phone
    await route.fulfill({ json: { id: 'entry-1', code: 'support-demo' } })
  })
  await page.route('**/api/v1/review/queue?*', route => route.fulfill({ json: { items: [], total: 0 } }))
  await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: [] } }))

  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('admin@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await expect(page.getByRole('heading', { name: 'Staff accounts' })).toBeVisible()
  await page.locator('#admin-support-select').selectOption('support-demo')
  await expect(page.locator('#support-phone')).toHaveValue('100')
  await page.locator('#support-phone').fill('109')
  await page.locator('#support-date').fill('2026-11-28')
  await page.locator('form:has(#support-code) button[type=submit], form:has(#support-code) button.secondary').click()
  await expect(page.getByRole('status').getByText('Support entry saved.')).toBeVisible()
  await page.locator('#admin-support-select').selectOption('support-demo')
  await expect(page.locator('#support-phone')).toHaveValue('109')
})

test('administrator loads all staff configuration pages and hides the setup secret', async ({ page }) => {
  const units = Array.from({ length: 42 }, (_, index) => ({ id: `unit-${index + 1}`, name: `Fictional unit ${index + 1}`, pilot_enabled: false }))
  const staff = Array.from({ length: 22 }, (_, index) => ({ id: `staff-${index + 1}`, email: `person-${index + 1}@example.test`, role: 'reviewer', active: true, unit_id: null }))
  const audit = Array.from({ length: 22 }, (_, index) => ({ id: index + 1, action: `fictional.action.${index + 1}`, at: '2026-12-05T00:00:00Z', entry_hash: 'a'.repeat(64) }))
  let created = 0
  let responseMinutes: number | null = null
  const pageOf = <T,>(url: string, rows: T[]) => {
    const query = new URL(url).searchParams
    return { items: rows.slice(Number(query.get('offset')), Number(query.get('offset')) + Number(query.get('limit'))) }
  }
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-admin-token', role: 'administrator', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/admin/units?*', route => route.fulfill({ json: pageOf(route.request().url(), units) }))
  await page.route('**/api/v1/admin/audit?*', route => route.fulfill({ json: pageOf(route.request().url(), audit) }))
  await page.route('**/api/v1/admin/analytics', route => route.fulfill({ json: { status: {}, severity: {} } }))
  await page.route('**/api/v1/admin/review-response-targets', route => route.fulfill({ json: { items: [{ severity: 'Critical', minutes: responseMinutes }] } }))
  await page.route('**/api/v1/admin/review-response-targets/Critical', async route => {
    expect(route.request().method()).toBe('PUT')
    expect(route.request().postDataJSON()).toMatchObject({ minutes: 60, reason: 'Fictional response target' })
    responseMinutes = 60
    await route.fulfill({ json: { severity: 'Critical', minutes: 60 } })
  })
  await page.route('**/api/v1/admin/review-escalations/run', route => route.fulfill({ json: { overdue: 1, newly_escalated: 1 } }))
  await page.route('**/api/v1/staff/users?*', route => route.fulfill({ json: pageOf(route.request().url(), staff) }))
  await page.route('**/api/v1/staff/users', async route => {
    created += 1
    expect(route.request().postDataJSON()).toMatchObject({ role: 'officer', unit_id: 'unit-42' })
    await route.fulfill({ status: 201, json: { id: 'staff-new', email: 'new@example.test', role: 'officer', totp_setup_secret_once: 'FICTIONAL-SETUP-SECRET' } })
  })
  await page.route('**/api/v1/support/directory', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/queue?*', route => route.fulfill({ json: { items: [], total: 0 } }))
  await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: [] } }))

  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('admin@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible()

  await page.getByRole('button', { name: 'Load more units' }).click()
  await expect(page.locator('#admin-unit option')).toHaveCount(41)
  await page.getByRole('button', { name: 'Load more units' }).click()
  await expect(page.locator('#admin-unit option')).toHaveCount(43)
  await expect(page.getByRole('button', { name: 'Load more units' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Load more staff' }).click()
  await expect(page.getByText('person-22@example.test')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Load more staff' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Load more audit entries' }).click()
  await expect(page.getByText('fictional.action.22', { exact: false })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Load more audit entries' })).toHaveCount(0)

  await page.locator('#admin-role').selectOption('officer')
  await page.locator('#admin-email').fill('new@example.test')
  await page.locator('#admin-password').fill('fictional-password')
  await page.getByRole('button', { name: 'Add staff member' }).click()
  expect(created).toBe(0)
  await expect(page.locator('#admin-unit')).toHaveAttribute('required', '')
  await page.locator('#admin-unit').selectOption('unit-42')
  await page.getByRole('button', { name: 'Add staff member' }).click()
  await expect(page.getByText('FICTIONAL-SETUP-SECRET')).toBeVisible()
  expect(created).toBe(1)
  await page.getByRole('button', { name: 'Hide setup secret' }).click()
  await expect(page.getByText('FICTIONAL-SETUP-SECRET')).toHaveCount(0)
  await page.locator('#response-minutes-Critical').fill('60')
  await page.locator('#response-reason-Critical').fill('Fictional response target')
  await page.getByRole('button', { name: 'Save response target' }).click()
  await expect(page.locator('#response-minutes-Critical')).toHaveValue('60')
  await page.getByRole('button', { name: 'Check overdue reports' }).click()
  await expect(page.getByText('1 newly escalated report(s).', { exact: false })).toBeVisible()
})

test('police pilot distinguishes a failed request from a disabled pilot', async ({ page }) => {
  let requests = 0
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-officer-token', role: 'officer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/police/queue', route => {
    requests += 1
    return route.fulfill({ status: requests === 1 ? 500 : 503, json: { detail: requests === 1 ? 'Temporary queue failure' : 'Police pilot is disabled' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('officer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await expect(page.getByRole('alert')).toContainText('Temporary queue failure')
  await expect(page.getByText('The pilot is disabled or no unit is configured.')).toHaveCount(0)
  await page.getByRole('button', { name: 'Retry' }).click()
  await expect(page.getByText('The pilot is disabled or no unit is configured.', { exact: false })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
  await expect(page.getByText('No cases for this unit.')).toHaveCount(0)
})

test('pilot identity reveal is scoped to its case and can be hidden', async ({ page }) => {
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-officer-token', role: 'officer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/police/queue', route => route.fulfill({ json: { items: [
    { id: 'case-one', complaint_id: 'OBH-ONE', severity: 'High', status: 'Claimed' },
    { id: 'case-two', complaint_id: 'OBH-TWO', severity: 'Medium', status: 'Claimed' },
  ] } }))
  await page.route('**/api/v1/police/cases/case-one/identity', route => route.fulfill({ json: { full_name: 'Fictional Private Name' } }))
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('officer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  const first = page.locator('.workspace-section').filter({ hasText: 'OBH-ONE' })
  const second = page.locator('.workspace-section').filter({ hasText: 'OBH-TWO' })
  await first.getByRole('button', { name: 'Check consent and reveal identity' }).click()
  await expect(first.getByText('Fictional Private Name', { exact: false })).toBeVisible()
  await expect(second.getByText('Fictional Private Name', { exact: false })).toHaveCount(0)
  await first.getByRole('button', { name: 'Hide sensitive details' }).click()
  await expect(page.getByText('Fictional Private Name', { exact: false })).toHaveCount(0)
})

test('pilot evidence requires deliberate reveal and hides a failed integrity check', async ({ page }) => {
  let reveals = 0
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-officer-token', role: 'officer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/police/queue', route => route.fulfill({ json: { items: [{ id: 'case-one', complaint_id: 'OBH-ONE', severity: 'High', status: 'Claimed' }] } }))
  await page.route('**/api/v1/police/cases/case-one/evidence', route => route.fulfill({ json: { items: [
    { id: 'evidence-one', filename: 'fictional.png', sha256: 'a'.repeat(64), derivative_available: true },
    { id: 'evidence-two', filename: 'fictional-video.mp4', sha256: 'b'.repeat(64), derivative_available: false },
  ] } }))
  await page.route('**/api/v1/police/cases/case-one/evidence/evidence-one/reveal', route => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers().authorization).toBe('Bearer fictional-officer-token')
    reveals += 1
    return reveals === 1
      ? route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=', 'base64') })
      : route.fulfill({ status: 409, json: { detail: 'Evidence integrity check failed' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('officer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  const card = page.locator('.workspace-section').filter({ hasText: 'OBH-ONE' })
  await card.getByRole('button', { name: 'Evidence list' }).click()
  await expect(card.getByText('fictional.png')).toBeVisible()
  await expect(card.getByText('No sanitised image is available for this file.')).toBeVisible()
  await expect(card.locator('img')).toHaveCount(0)
  await card.getByRole('button', { name: 'Reveal image deliberately' }).click()
  await expect(card.locator('img')).toBeVisible()
  await card.getByRole('button', { name: 'Hide image' }).click()
  await expect(card.locator('img')).toHaveCount(0)
  await card.getByRole('button', { name: 'Reveal image deliberately' }).click()
  await expect(page.getByRole('alert')).toContainText('Evidence integrity check failed')
  await expect(card.locator('img')).toHaveCount(0)
})

test('reviewer can hide a revealed image and releases it when leaving the case', async ({ page }) => {
  await page.addInitScript(() => {
    const original = URL.revokeObjectURL.bind(URL)
    URL.revokeObjectURL = url => {
      document.documentElement.dataset.revokedImages = String(Number(document.documentElement.dataset.revokedImages || 0) + 1)
      original(url)
    }
  })
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-reviewer-token', role: 'reviewer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/queue?*', route => route.fulfill({ json: { total: 1, items: [{ id: 'case-1', complaint_id: 'OBH-ONE', title: 'Fictional report', severity: 'Medium', status: 'Submitted', created_at: '2026-11-28T00:00:00Z' }] } }))
  await page.route('**/api/v1/review/cases/case-1', route => route.fulfill({ json: { id: 'case-1', complaint_id: 'OBH-ONE', title: 'Fictional report', description: 'Fictional case description.', severity: 'Medium', status: 'Submitted', targeted_person: true, safety_signals: '[]', privacy_level: 1, citizen_linked: false, false_report_recorded: false } }))
  for (const path of ['notes', 'messages', 'witnesses', 'predictions']) await page.route(`**/api/v1/review/cases/case-1/${path}`, route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/categories', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/cases/case-1/evidence', route => route.fulfill({ json: { items: [{ id: 'evidence-one', filename: 'fictional.png', sha256: 'a'.repeat(64), derivative_available: true, integrity_failed: false }] } }))
  await page.route('**/api/v1/review/cases/case-1/evidence/evidence-one/reveal', route => {
    expect(route.request().method()).toBe('POST')
    expect(route.request().headers().authorization).toBe('Bearer fictional-reviewer-token')
    return route.fulfill({ contentType: 'image/png', body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lXcAAAAASUVORK5CYII=', 'base64') })
  })

  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('reviewer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await page.getByRole('button', { name: 'Open' }).click()

  await page.getByRole('button', { name: 'Reveal image deliberately' }).click()
  await expect(page.locator('.revealed-evidence')).toBeVisible()
  await page.getByRole('button', { name: 'Hide image' }).click()
  await expect(page.locator('.revealed-evidence')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => Number(document.documentElement.dataset.revokedImages || 0))).toBe(1)

  await page.getByRole('button', { name: 'Reveal image deliberately' }).click()
  await expect(page.locator('.revealed-evidence')).toBeVisible()
  await page.getByRole('button', { name: 'Back to queue' }).click()
  await expect(page.locator('.revealed-evidence')).toHaveCount(0)
  await expect.poll(() => page.evaluate(() => Number(document.documentElement.dataset.revokedImages || 0))).toBe(2)
})

test('review queue loads the next API page and disables the final next control', async ({ page }) => {
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-reviewer-token', role: 'reviewer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/queue?*', route => {
    const offset = Number(new URL(route.request().url()).searchParams.get('offset'))
    const item = offset === 0
      ? { id: 'case-first', complaint_id: 'OBH-FIRST', title: 'First page case', severity: 'High', status: 'Submitted', created_at: '2026-11-28T00:00:00Z', review_due_at: '2026-12-05T00:00:00Z', review_overdue: true, review_escalated_at: '2026-12-05T00:10:00Z' }
      : { id: 'case-last', complaint_id: 'OBH-LAST', title: 'Last page case', severity: 'Low', status: 'Submitted', created_at: '2026-11-28T00:00:00Z' }
    return route.fulfill({ json: { total: 21, items: [item] } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('reviewer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await expect(page.getByText('First page case')).toBeVisible()
  await expect(page.getByText('Flagged for administrator', { exact: false })).toBeVisible()
  await expect(page.locator('.queue-list').getByText('Overdue', { exact: false })).toBeVisible()
  await page.getByRole('button', { name: 'Next page' }).click()
  await expect(page.getByText('Last page case')).toBeVisible()
  await expect(page.getByText('First page case')).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled()
  await page.getByRole('button', { name: 'Previous page' }).click()
  await expect(page.getByText('Filters search every open report, not just this page.', { exact: false })).toBeVisible()
  const seen: string[] = []
  await page.unroute('**/api/v1/review/queue?*')
  await page.route('**/api/v1/review/queue?*', route => {
    const params = new URL(route.request().url()).searchParams
    seen.push(params.toString())
    const filtered = params.get('severity') === 'Low' || params.get('q') || params.get('overdue')
    return route.fulfill({ json: filtered ? { total: 1, items: [{ id: 'case-last', complaint_id: 'OBH-LAST', title: 'Last page case', severity: 'Low', status: 'Submitted', created_at: '2026-11-28T00:00:00Z' }] } : { total: 0, items: [] } })
  })
  await page.locator('#review-filter-severity').selectOption('Low')
  await expect(page.getByText('Last page case')).toBeVisible()
  await page.locator('#review-filter-overdue').selectOption('true')
  await page.locator('#review-filter-query').fill('OBH-LAST')
  await expect.poll(() => seen.some(value => value.includes('severity=Low') && value.includes('overdue=true') && value.includes('q=OBH-LAST') && value.includes('offset=0'))).toBe(true)
  await page.getByRole('button', { name: 'Clear filters' }).click()
  await expect(page.getByText('No reports are waiting now.', { exact: false })).toBeVisible()
  await expect.poll(() => seen[seen.length - 1]).toBe('limit=20&offset=0')
  await page.locator('#review-filter-status').selectOption('Reviewed')
  await expect(page.getByText('No reports match these filters.')).toBeVisible()
})

test('review queue offers retry after an API failure', async ({ page }) => {
  let calls = 0
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-reviewer-token', role: 'reviewer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/queue?*', route => {
    calls += 1
    return route.fulfill(calls === 1 ? { status: 500, json: { detail: 'Queue temporarily unavailable' } } : { json: { total: 0, items: [] } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('reviewer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await expect(page.getByRole('alert')).toContainText('Queue temporarily unavailable')
  await page.getByRole('alert').getByRole('button', { name: 'Reload' }).click()
  await expect(page.getByText('No reports are waiting now.')).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('reviewer feedback on an AI suggestion leaves the case decision unchanged', async ({ page }) => {
  let reviewState = 'pending'
  await page.route('**/api/v1/staff/login', route => route.fulfill({ json: { token: 'fictional-reviewer-token', role: 'reviewer', expires_in_seconds: 3600 } }))
  await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/queue?*', route => route.fulfill({ json: { total: 1, items: [{ id: 'case-1', complaint_id: 'OBH-ONE', title: 'Fictional report', severity: 'Medium', status: 'Submitted', created_at: '2026-11-28T00:00:00Z' }] } }))
  await page.route('**/api/v1/review/cases/case-1', route => route.fulfill({ json: { id: 'case-1', complaint_id: 'OBH-ONE', title: 'Fictional report', description: 'Fictional case description.', severity: 'Medium', status: 'Submitted', targeted_person: true, safety_signals: '[]', privacy_level: 1, citizen_linked: false, false_report_recorded: false } }))
  for (const path of ['notes', 'messages', 'evidence', 'witnesses']) await page.route(`**/api/v1/review/cases/case-1/${path}`, route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/categories', route => route.fulfill({ json: { items: [] } }))
  await page.route('**/api/v1/review/cases/case-1/predictions', route => route.fulfill({ json: { items: [{ id: 'prediction-1', label: 'possible harassment', confidence: 0.62, provider: 'development heuristic', model_version: 'demo-1', review_state: reviewState }] } }))
  await page.route('**/api/v1/review/cases/case-1/predictions/prediction-1/review', async route => {
    expect(route.request().method()).toBe('POST')
    reviewState = route.request().postDataJSON().state
    expect(['confirmed', 'dismissed']).toContain(reviewState)
    await route.fulfill({ json: { id: 'prediction-1', label: 'possible harassment', model_version: 'demo-1', review_state: reviewState, case_status: 'Submitted', note: 'Reviewer feedback only' } })
  })
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill('reviewer@example.test')
  await page.locator('#password').fill('fictional-password')
  await page.locator('#code').fill('123456')
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await page.getByRole('button', { name: 'Open' }).click()
  await expect(page.getByText('Fictional case description.')).toBeVisible()
  await page.getByRole('button', { name: 'Confirm suggestion' }).click()
  await expect(page.getByRole('status').getByText('Suggestion review saved.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Confirm suggestion' })).toBeDisabled()
  await page.getByRole('button', { name: 'Dismiss suggestion' }).click()
  await expect(page.getByRole('button', { name: 'Dismiss suggestion' })).toBeDisabled()
  await expect(page.locator('.meta-line')).toContainText('Submitted')
})

test('real staff MFA login enforces roles and logout revokes the session', async ({ request, page }) => {
  const fixturePath = join(tmpdir(), 'obhijoghub-e2e-staff-8019.json')
  const fixture = JSON.parse(readFileSync(fixturePath, 'utf8')) as Record<string, { email: string; password: string; totp_secret: string }>
  unlinkSync(fixturePath)
  const code = (secret: string) => execFileSync(process.env.E2E_PYTHON || 'python', [
    '-c', 'from app.core.security import totp_code; import sys; print(totp_code(sys.argv[1]))', secret,
  ], { cwd: join(process.cwd(), '..', 'api'), encoding: 'utf8' }).trim()
  const api = 'http://127.0.0.1:8019/api/v1'
  const reviewerCode = code(fixture.reviewer.totp_secret)
  const wrongCode = (reviewerCode[0] === '0' ? '1' : '0') + reviewerCode.slice(1)
  const wrong = await request.post(`${api}/staff/login`, { data: { email: fixture.reviewer.email, password: fixture.reviewer.password, totp_code: wrongCode } })
  expect(wrong.status()).toBe(401)
  const reviewerLogin = await request.post(`${api}/staff/login`, { data: { email: fixture.reviewer.email, password: fixture.reviewer.password, totp_code: reviewerCode } })
  expect(reviewerLogin.status()).toBe(200)
  const reviewer = await reviewerLogin.json()
  expect(reviewer.role).toBe('reviewer')
  const headers = { Authorization: `Bearer ${reviewer.token}` }
  const queue = await request.get(`${api}/review/queue`, { headers })
  expect(queue.status()).toBe(200)
  const reviewCase = (await queue.json()).items.find((item: { complaint_id: string }) => item.complaint_id === 'OBH-REVIEW-DEMO')
  expect(reviewCase).toBeTruthy()
  const decision = await request.post(`${api}/review/cases/${reviewCase.id}/decision`, {
    headers, data: { category_slug: null, severity: 'High', reason: 'Fictional reviewer decision with a recorded reason.' },
  })
  expect(decision.status()).toBe(200)
  expect((await decision.json()).status).toBe('Reviewed')
  expect((await request.get(`${api}/admin/analytics`, { headers })).status()).toBe(403)
  expect((await request.post(`${api}/staff/logout`, { headers, data: {} })).status()).toBe(200)
  expect((await request.get(`${api}/review/queue`, { headers })).status()).toBe(401)

  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
  await page.locator('#email').fill(fixture.administrator.email)
  await page.locator('#password').fill(fixture.administrator.password)
  await page.locator('#code').fill(code(fixture.administrator.totp_secret))
  await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()
  await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible()
})

for (const role of ['administrator', 'reviewer', 'officer'] as const) {
  test(`${role} workspace fits mobile and tablet widths with reduced motion`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.route('**/api/v1/staff/login', route => route.fulfill({ json: {
      token: `fictional-${role}-token`, role, expires_in_seconds: 3600,
    } }))
    if (role === 'administrator') {
      await page.route('**/api/v1/admin/units?*', route => route.fulfill({ json: { items: [{ id: 'unit-1', name: 'Fictional unit', pilot_enabled: false }] } }))
      await page.route('**/api/v1/admin/audit?*', route => route.fulfill({ json: { items: [] } }))
      await page.route('**/api/v1/admin/analytics', route => route.fulfill({ json: { status: {}, severity: {} } }))
      await page.route('**/api/v1/admin/review-response-targets', route => route.fulfill({ json: { items: [] } }))
      await page.route('**/api/v1/staff/users?*', route => route.fulfill({ json: { items: [] } }))
      await page.route('**/api/v1/support/directory', route => route.fulfill({ json: { items: [] } }))
    }
    if (role !== 'officer') {
      await page.route('**/api/v1/review/queue?*', route => route.fulfill({ json: { items: [], total: 0 } }))
      await page.route('**/api/v1/review/appeals?status=pending', route => route.fulfill({ json: { items: [] } }))
    } else {
      await page.route('**/api/v1/police/queue', route => route.fulfill({ status: 503, json: { detail: 'Police pilot is disabled' } }))
    }

    for (const width of [360, 768]) {
      await page.setViewportSize({ width, height: 800 })
      await page.goto('/')
      await page.getByRole('button', { name: 'English', exact: true }).click()
      await page.getByRole('navigation').getByRole('button', { name: 'Staff' }).click()
      await page.locator('#email').fill(`${role}@example.test`)
      await page.locator('#password').fill('fictional-password')
      await page.locator('#code').fill('123456')
      await page.locator('.staff-panel button[type=submit], .staff-panel .form-submit').click()

      if (role === 'administrator') {
        await expect(page.getByRole('heading', { name: 'Administration' })).toBeVisible()
        await expect(page.locator('#admin-email')).toBeVisible()
        await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
      } else if (role === 'reviewer') {
        await expect(page.getByRole('heading', { name: 'Review queue' })).toBeVisible()
        await expect(page.getByText('No reports are waiting now.')).toBeVisible()
      } else {
        await expect(page.getByRole('heading', { name: 'Police pilot queue' })).toBeVisible()
        await expect(page.getByText('The pilot is disabled or no unit is configured.', { exact: false })).toBeVisible()
      }

      expect(await page.evaluate(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)).toBe(true)
      expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe('auto')
      const dimensions = await page.evaluate(() => ({
        content: document.documentElement.scrollWidth,
        viewport: document.documentElement.clientWidth,
      }))
      expect(dimensions.content, `${role} at ${width}px overflows horizontally`).toBeLessThanOrEqual(dimensions.viewport)
    }
  })
}
