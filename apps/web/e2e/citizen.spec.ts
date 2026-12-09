import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

async function english(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
}

async function track(page: Page, id: string, phrase: string) {
  await page.getByRole('navigation').getByRole('button', { name: 'Track a case' }).click()
  await page.locator('#complaint_id').fill(id)
  await page.locator('#passphrase').fill(phrase)
  await page.getByRole('button', { name: 'View status', exact: true }).click()
  await expect(page.locator('.case-head')).toContainText(id)
}

function fictionalDocument() {
  const digits = Date.now().toString()
  const script = `from reportlab.pdfgen.canvas import Canvas
import io, sys
out = io.BytesIO()
c = Canvas(out)
for y, text in [(760, 'Name: Fictional Citizen'), (740, 'DOB: 01/02/2001'), (720, 'NID: ' + sys.argv[1])]:
    c.drawString(30, y, text)
c.save()
sys.stdout.buffer.write(out.getvalue())`
  return { digits, file: { name: 'fictional.pdf', mimeType: 'application/pdf',
    buffer: execFileSync(process.env.E2E_PYTHON || 'python', ['-c', script, digits]) } }
}

test('register, confirm a fictional document, report, track, preserve evidence and manage witnesses', async ({ page, browser }) => {
  const doc = fictionalDocument()
  const email = randomUUID() + '@example.test'
  const password = randomUUID()
  await english(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Start a report' }).click()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(email)
  await page.locator('#citizen-password').fill(password)
  await page.locator('.auth-panel button[type=submit], .auth-panel .form-submit').click()
  await page.locator('#nid-file').setInputFiles(doc.file)
  await page.locator('.onboarding-panel .form-submit').click()
  await expect(page.locator('#confirmed-nid')).toHaveValue(doc.digits)
  await expect(page.locator('#profile-name')).toHaveValue('Fictional Citizen')
  await expect(page.locator('#profile-dob')).toHaveValue('2001-02-01')
  await page.locator('#profile-phone').fill('01700000000')
  await page.locator('#profile-district').fill('Dhaka')
  await page.locator('[name=reviewed]').check()
  await page.locator('.onboarding-panel .form-submit').click()
  await page.locator('#title').fill('Fictional report for testing')
  await page.locator('#description').fill('This fictional incident is submitted only to the isolated browser test database.')
  await page.locator('[name=targeted_person]').check()
  await page.getByRole('button', { name: 'Create report' }).click()
  const id = await page.locator('.success .credential strong').first().innerText()
  const phrase = await page.locator('.passphrase').innerText()
  expect(phrase.split(/\s+/)).toHaveLength(6)
  await page.getByRole('checkbox', { name: /I have saved/ }).check()
  await track(page, id, phrase)
  await expect(page.locator('body')).not.toContainText(doc.digits)
  await page.locator('#case-message').fill('A fictional citizen update')
  await page.getByRole('button', { name: 'Send message' }).click()
  await expect(page.locator('.message-list')).toContainText(['A fictional citizen update'])
  const evidence = page.getByRole('heading', { name: 'Preserve evidence' }).locator('..')
  await evidence.locator('#case-file').setInputFiles(doc.file)
  let uploads = 0
  page.on('request', request => { if (request.url().endsWith('/evidence/upload')) uploads++ })
  await evidence.getByRole('button', { name: 'Preserve approved file' }).click()
  await expect(evidence.getByRole('alert')).toBeVisible()
  expect(uploads).toBe(0)
  await evidence.getByRole('checkbox').check()
  await evidence.getByRole('button', { name: 'Preserve approved file' }).click()
  await expect(evidence.getByText('fictional.pdf')).toBeVisible()
  const download = page.waitForEvent('download')
  await evidence.getByRole('button', { name: 'Verify and download' }).click()
  expect((await download).suggestedFilename()).toBe('fictional.pdf')

  // Image forensics: signs of editing with reasons, a plain-language summary and the error level map.
  await evidence.locator('#case-file').setInputFiles({ name: 'edited.jpg', mimeType: 'image/jpeg',
    buffer: Buffer.from('/9j/4AAQSkZJRgABAQAAAQABAAD/4QAwRXhpZgAATU0AKgAAAAgAAQExAAIAAAANAAAAGgAAAABTbmFwc2VlZCAyLjAAAP/bAEMABgQFBgUEBgYFBgcHBggKEAoKCQkKFA4PDBAXFBgYFxQWFhodJR8aGyMcFhYgLCAjJicpKikZHy0wLSgwJSgpKP/bAEMBBwcHCggKEwoKEygaFhooKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKP/AABEIADAAMAMBIgACEQEDEQH/xAAfAAABBQEBAQEBAQAAAAAAAAAAAQIDBAUGBwgJCgv/xAC1EAACAQMDAgQDBQUEBAAAAX0BAgMABBEFEiExQQYTUWEHInEUMoGRoQgjQrHBFVLR8CQzYnKCCQoWFxgZGiUmJygpKjQ1Njc4OTpDREVGR0hJSlNUVVZXWFlaY2RlZmdoaWpzdHV2d3h5eoOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4eLj5OXm5+jp6vHy8/T19vf4+fr/xAAfAQADAQEBAQEBAQEBAAAAAAAAAQIDBAUGBwgJCgv/xAC1EQACAQIEBAMEBwUEBAABAncAAQIDEQQFITEGEkFRB2FxEyIygQgUQpGhscEJIzNS8BVictEKFiQ04SXxFxgZGiYnKCkqNTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqCg4SFhoeIiYqSk5SVlpeYmZqio6Slpqeoqaqys7S1tre4ubrCw8TFxsfIycrS09TV1tfY2dri4+Tl5ufo6ery8/T19vf4+fr/2gAMAwEAAhEDEQA/APnD+y/9mj+y/wDZruf7M/2aP7M/2aAOG/sv/Zo/sv8A2a7n+zP9mj+zP9mgDhv7L/2aP7L/ANmu5/sz/Zo/sz/ZoA7n+zP9mj+zP9mu5/sv/Z/Sj+y/9n9KAOG/sz/Zo/sz/Zruf7L/ANn9KP7L/wBn9KAOG/sz/Zo/sz/Zruf7L/2f0o/sv/Z/SgDuf7M/2aP7M/2a7n+zP9mj+zP9mgDhv7M/2aP7M/2a7n+zP9mj+zP9mgDhv7M/2aP7M/2a7n+zP9mj+zP9mgD/2Q==', 'base64') })
  await evidence.getByRole('checkbox').check()
  await evidence.getByRole('button', { name: 'Preserve approved file' }).click()
  const photo = evidence.locator('li', { hasText: 'edited.jpg' })
  await photo.getByRole('button', { name: 'Check for signs of editing' }).click()
  await expect(photo.getByText('Some signs of manipulation found', { exact: true })).toBeVisible()
  await expect(photo.getByText(/names an image-editing app \(Snapseed 2\.0\)/).first()).toBeVisible()
  await expect(photo.getByText(/not proof that the image is real or fake/).first()).toBeVisible()
  await expect(photo.getByRole('link', { name: 'TinEye' })).toHaveAttribute('rel', 'noopener noreferrer')
  await photo.getByRole('button', { name: 'Show error level map' }).click()
  await expect(photo.getByRole('img', { name: 'Show error level map' })).toBeVisible()
  const copy = page.waitForEvent('download')
  await photo.getByRole('button', { name: 'Download copy without location data' }).click()
  expect((await copy).suggestedFilename()).toMatch(/-no-location\.png$/)

  // Audio evidence: the voice-clone warning says plainly when its model is not available.
  await evidence.locator('#case-file').setInputFiles({ name: 'voice-note.wav', mimeType: 'audio/wav', buffer: silentWav() })
  await evidence.getByRole('checkbox').check()
  await evidence.getByRole('button', { name: 'Preserve approved file' }).click()
  const voice = evidence.locator('li', { hasText: 'voice-note.wav' })
  await voice.getByRole('button', { name: 'Check for signs of editing' }).click()
  await expect(voice.getByText('Not enough checks could run', { exact: true })).toBeVisible()
  await expect(voice.getByText(/Cloned or synthetic voice: This model-based check is not available/)).toBeVisible()
  await expect(voice.getByRole('heading', { name: 'How to check the voice yourself' })).toBeVisible()
  await expect(voice.getByText(/Call the person back on a number you already know/)).toBeVisible()
  await expect(voice.getByRole('button', { name: 'Show error level map' })).toHaveCount(0)
  await expect(voice.getByRole('link', { name: 'TinEye' })).toHaveCount(0)

  const invite = page.getByRole('heading', { name: 'Witness invitations' }).locator('..')
  await invite.locator('#witness-label').fill('First fictional witness')
  await invite.getByRole('button', { name: 'Create private witness token' }).click()
  const token = await invite.locator('.witness-token strong').innerText()
  await invite.getByRole('button', { name: 'Cancel invitation' }).click()
  await expect(invite.getByText(/Cancelled/)).toBeVisible()
  const witness = await browser.newPage()
  await english(witness)
  await witness.getByRole('navigation').getByRole('button', { name: 'Witness' }).click()
  await witness.locator('#witness-token').fill(token)
  await witness.getByRole('button', { name: 'Open invitation' }).click()
  await expect(witness.getByRole('alert')).toContainText('expired')
  await invite.getByRole('button', { name: 'Create private witness token' }).click()
  await witness.locator('#witness-token').fill(await invite.locator('.witness-token strong').innerText())
  await witness.getByRole('button', { name: 'Open invitation' }).click()
  await witness.locator('#witness-statement').fill('A fictional independent witness statement for this test.')
  await witness.locator('[name=truth]').check()
  await witness.getByRole('button', { name: 'Submit statement' }).click()
  await expect(witness.getByRole('status')).toContainText('preserved')
  await witness.close()

  await page.locator('.citizen-chip').click()
  await track(page, id, phrase)
  await expect(page.getByText('A fictional citizen update')).toBeVisible()
  await expect(page.getByText('A fictional independent witness statement', { exact: false })).toHaveCount(0)
  await expect(page.locator('#witness-label')).toHaveCount(0)
  await page.getByRole('navigation').getByRole('button', { name: 'Start a report' }).click()
  await page.locator('#citizen-email').fill(email)
  await page.locator('#citizen-password').fill(password)
  await page.locator('.auth-panel .form-submit').click()
  await expect(page.locator('#title')).toBeVisible()
})

test('tracked case permits notifications, appeal, consent, reopening, severity, draft approval and PDF', async ({ page }, info) => {
  await english(page)
  await track(page, 'OBH-BROWSER-DEMO', 'six fictional words for browser tests')
  await page.locator('.case-head').scrollIntoViewIfNeeded()
  await page.screenshot({ path: info.outputPath('case-workspace.png') })
  const notice = page.getByRole('heading', { name: 'Notifications' }).locator('..')
  await notice.getByRole('button', { name: 'Mark as read' }).first().click()
  await expect(notice.getByText(/ · Read$/).first()).toBeVisible()
  await page.locator('#appeal-statement').fill('This is a fictional appeal with enough information for an independent human review.')
  await page.getByRole('button', { name: 'Submit an appeal' }).click()
  await expect(page.getByText(/Appeal status · Pending/)).toBeVisible()
  await page.locator('#consent-purpose').fill('Discuss this fictional case')
  await page.getByRole('button', { name: 'Grant consent' }).click()
  await page.getByRole('button', { name: 'Revoke consent' }).click()
  await expect(page.getByText('No active disclosure consent.')).toBeVisible()
  await page.locator('#case-reason').fill('Additional fictional context')
  await page.getByRole('button', { name: 'Reopen case', exact: true }).click()
  await page.locator('#victim-severity').selectOption('High')
  await page.locator('#case-reason').fill('Time-sensitive fictional development')
  await page.getByRole('button', { name: 'Raise severity', exact: true }).click()
  await expect(page.locator('.case-detail dd').first()).toHaveText('High')
  await page.getByRole('button', { name: 'Approve draft', exact: true }).click()
  await expect(page.locator('#draft-bn')).toBeVisible()
  await page.locator('[name=reviewed]').check()
  await page.getByRole('button', { name: 'Approve draft', exact: true }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: 'Download PDF report pack' }).click()
  expect((await download).suggestedFilename()).toBe('OBH-BROWSER-DEMO.pdf')
  await page.reload()
  await english(page)
  await track(page, 'OBH-BROWSER-DEMO', 'six fictional words for browser tests')
  await expect(page.getByText(/Appeal status · Pending/)).toBeVisible()
})

test('directory distinguishes a network failure from an empty response and offers retry', async ({ page }) => {
  await page.route('**/api/v1/support/directory', route => route.abort())
  await english(page)
  await expect(page.getByText('Showing offline emergency numbers.')).toBeVisible()
  await page.unroute('**/api/v1/support/directory')
  await page.route('**/api/v1/support/directory', route => route.fulfill({ json: { items: [] } }))
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect(page.getByText('No entries have been published yet.')).toBeVisible()
})

test('expired onboarding session returns to sign-in and discards the document', async ({ page }) => {
  await english(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Start a report' }).click()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(randomUUID() + '@example.test')
  await page.locator('#citizen-password').fill(randomUUID())
  await page.locator('.auth-panel .form-submit').click()
  await page.route('**/onboarding/nid/extract', route => route.fulfill({ status: 401, json: { detail: 'Citizen session expired' } }))
  await page.locator('#nid-file').setInputFiles(fictionalDocument().file)
  await page.locator('.onboarding-panel .form-submit').click()
  await expect(page.locator('#citizen-email')).toBeVisible()
  await expect(page.getByRole('alert')).toContainText('session ended')
  await expect(page.locator('#nid-file')).toHaveCount(0)
})

for (const width of [360, 768, 1280]) {
  test(`Bangla and English at ${width}px with keyboard navigation and static artwork`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 })
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await expect(page.locator('html')).toHaveAttribute('lang', 'bn')
    await page.keyboard.press('Tab')
    await expect(page.locator('.skip')).toBeFocused()
    await page.keyboard.press('Enter')
    await expect(page.locator('#main')).toBeFocused()
    await expect(page.locator('.scene-fallback')).toBeVisible()
    await expect(page.locator('.hero-art canvas')).toHaveCount(0)
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
    await page.locator('#main').blur()
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }))
    await page.screenshot({ path: info.outputPath(`citizen-home-bn-${width}.png`) })
    await page.getByRole('button', { name: 'English' }).click()
    await expect(page.locator('html')).toHaveAttribute('lang', 'en')
    await track(page, 'OBH-BROWSER-DEMO', 'six fictional words for browser tests')
    await expect(page.getByRole('heading', { name: 'Case activity' })).toBeVisible()
    await page.getByRole('link', { name: 'Preserve evidence' }).click()
    await expect(page.locator('#case-evidence')).toBeFocused()
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width)
  })
}

test('WebGL unavailable keeps the report entry usable', async ({ page }) => {
  await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext
    Object.defineProperty(HTMLCanvasElement.prototype, 'getContext', {
      value: function (this: HTMLCanvasElement, kind: string, ...args: unknown[]) {
        return kind.includes('webgl') ? null : Reflect.apply(original, this, [kind, ...args])
      },
    })
  })
  await english(page)
  await expect(page.locator('.scene-fallback')).toBeVisible()
  await page.getByRole('navigation').getByRole('button', { name: 'Start a report' }).click()
  await expect(page.locator('#citizen-email')).toBeVisible()
})

test('duplicate and unreadable identity documents can be corrected in place', async ({ page, request }) => {
  const doc = fictionalDocument()
  const api = 'http://127.0.0.1:8019/api/v1'
  const owner = await request.post(api + '/citizens/register', { data: {
    email: randomUUID() + '@example.test', password: randomUUID(),
  } })
  expect(owner.ok()).toBeTruthy()
  const headers = { Authorization: 'Bearer ' + (await owner.json()).token }
  const extracted = await request.post(api + '/citizens/onboarding/nid/extract', { headers, multipart: { file: doc.file } })
  expect(extracted.ok()).toBeTruthy()
  const completed = await request.post(api + '/citizens/onboarding/complete', { headers, data: {
    document_id: (await extracted.json()).document_id, confirmed_nid: doc.digits, full_name: 'Fictional Owner',
    date_of_birth: '2001-02-01', phone: '01700000002', district: 'Dhaka',
  } })
  expect(completed.ok()).toBeTruthy()
  await english(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Start a report' }).click()
  await page.locator('.auth-tabs button').nth(1).click()
  await page.locator('#citizen-email').fill(randomUUID() + '@example.test')
  await page.locator('#citizen-password').fill(randomUUID())
  await page.locator('.auth-panel .form-submit').click()
  await page.locator('#nid-file').setInputFiles({ ...doc.file, buffer: Buffer.from('invalid document') })
  await page.locator('.onboarding-panel .form-submit').click()
  await expect(page.getByRole('alert')).toContainText('valid PNG')
  await page.locator('#nid-file').setInputFiles(doc.file)
  await page.locator('.onboarding-panel .form-submit').click()
  await page.locator('#profile-phone').fill('01700000003')
  await page.locator('#profile-district').fill('Dhaka')
  await page.locator('[name=reviewed]').check()
  await page.locator('.onboarding-panel .form-submit').click()
  await expect(page.getByRole('alert')).toContainText('already linked')
  await page.getByRole('button', { name: 'বাংলা', exact: true }).click()
  await expect(page.getByRole('alert')).toContainText('অ্যাকাউন্ট')
  await page.getByRole('button', { name: 'অন্য নথি বাছুন' }).click()
  await expect(page.locator('#nid-file')).toBeVisible()
  await expect(page.locator('body')).not.toContainText(doc.digits)
})

test('keyboard users can open tracking, correct a missing field and navigate back', async ({ page }) => {
  await english(page)
  const button = page.getByRole('navigation').getByRole('button', { name: 'Track a case' })
  await button.focus()
  await page.keyboard.press('Enter')
  await expect(page.locator('#main')).toBeFocused()
  await page.keyboard.press('Tab')
  await expect(page.locator('#complaint_id')).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(page.locator('#complaint_id')).toHaveAttribute('aria-invalid', 'true')
  await expect(page.locator('#complaint_id')).toHaveAccessibleDescription(/Complete this field/)
  await page.locator('#complaint_id').fill('OBH-FICTIONAL')
  await expect(page.locator('#complaint_id')).not.toHaveAttribute('aria-invalid', 'true')
  await page.goBack()
  await expect(page.locator('.hero')).toBeVisible()
  await page.goForward()
  await expect(page.locator('#complaint_id')).toHaveValue('')
})

test('a failed activity request can be retried independently', async ({ page }) => {
  await page.route('**/api/v1/cases/messages/list?*', route => route.abort())
  await english(page)
  await track(page, 'OBH-BROWSER-DEMO', 'six fictional words for browser tests')
  const section = page.locator('#case-messages').locator('..')
  await expect(section.getByRole('alert')).toContainText('Connection failed')
  await expect(page.locator('#case-notifications').locator('..').locator('li').first()).toBeVisible()
  await page.unroute('**/api/v1/cases/messages/list?*')
  await section.getByRole('button', { name: 'Try again' }).click()
  await expect(section.getByText('No messages yet.')).toBeVisible()
})

test('the installed public shell works offline and excludes private requests', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow', reducedMotion: 'reduce' })
  const page = await context.newPage()
  await english(page)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await track(page, 'OBH-BROWSER-DEMO', 'six fictional words for browser tests')
  const cached = await page.evaluate(async () => {
    const groups = await Promise.all((await caches.keys()).map(async key => (await (await caches.open(key)).keys()).map(req => new URL(req.url).pathname)))
    return groups.flat()
  })
  expect(cached.some(url => url.endsWith('.js'))).toBe(true)
  expect(cached.every(url => url === '/' || url === '/manifest.webmanifest' || url.startsWith('/assets/'))).toBe(true)
  await context.setOffline(true)
  await page.goto('http://127.0.0.1:5179/')
  await expect(page.locator('.hero')).toBeVisible()
  await expect(page.locator('.support-number').first()).toBeVisible()
  await context.close()
})

test('the visible Three.js scene stops requesting frames off-screen', async ({ page }, info) => {
  await page.addInitScript(() => {
    const nextFrame = window.requestAnimationFrame.bind(window)
    window.requestAnimationFrame = callback => {
      const root = document.documentElement
      root.dataset.frames = String(Number(root.dataset.frames || 0) + 1)
      return nextFrame(callback)
    }
  })
  await english(page)
  await expect(page.locator('.hero-scene.is-ready canvas')).toBeVisible()
  const frames = () => page.evaluate(() => Number(document.documentElement.dataset.frames))
  const first = await frames()
  await expect.poll(frames).toBeGreaterThan(first)
  await page.screenshot({ path: info.outputPath('citizen-home-3d.png') })
  await page.locator('footer').scrollIntoViewIfNeeded()
  await expect(page.locator('.hero-art')).not.toBeInViewport()
  await page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 250)))
  const paused = await frames()
  await page.evaluate(() => new Promise<void>(resolve => setTimeout(resolve, 250)))
  expect(await frames()).toBe(paused)
  await page.locator('.hero-art').scrollIntoViewIfNeeded()
  await expect.poll(frames).toBeGreaterThan(paused)
})

/** A one-second silent 16-bit mono WAV file, built in memory. */
function silentWav(seconds = 1, rate = 8000) {
  const bytes = Math.round(seconds * rate) * 2
  const wav = Buffer.alloc(44 + bytes)
  wav.write('RIFF', 0); wav.writeUInt32LE(36 + bytes, 4); wav.write('WAVE', 8); wav.write('fmt ', 12)
  wav.writeUInt32LE(16, 16); wav.writeUInt16LE(1, 20); wav.writeUInt16LE(1, 22); wav.writeUInt32LE(rate, 24)
  wav.writeUInt32LE(rate * 2, 28); wav.writeUInt16LE(2, 32); wav.writeUInt16LE(16, 34)
  wav.write('data', 36); wav.writeUInt32LE(bytes, 40)
  return wav
}
