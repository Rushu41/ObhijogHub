import { test, expect, type Page } from '@playwright/test'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'

const DEMO_ID = 'OBH-BROWSER-DEMO'
const DEMO_PHRASE = 'six fictional words for browser tests'
const API_BASE = 'http://127.0.0.1:8019/api/v1'

async function english(page: Page) {
  await page.goto('/')
  await page.getByRole('button', { name: 'English', exact: true }).click()
}

function samplePng(width = 320, height = 180): Buffer {
  const script = `from PIL import Image, ImageDraw
import io, sys
w, h = int(sys.argv[1]), int(sys.argv[2])
img = Image.new("RGB", (w, h), (240, 248, 247))
d = ImageDraw.Draw(img)
d.rectangle([20, 20, 120, 90], fill=(12, 90, 96))
d.rectangle([150, 40, 290, 140], fill=(210, 80, 60))
out = io.BytesIO()
img.save(out, format="PNG")
sys.stdout.buffer.write(out.getvalue())`
  return execFileSync(process.env.E2E_PYTHON || 'python', ['-c', script, String(width), String(height)])
}

test('PWA manifest declares icons and share_target, and SW share handoff avoids CacheStorage', async ({ browser }) => {
  const context = await browser.newContext({ serviceWorkers: 'allow', reducedMotion: 'reduce' })
  const page = await context.newPage()
  await english(page)

  // Verify manifest icons and share_target.
  const manifest = await page.evaluate(() => fetch('/manifest.webmanifest').then(r => r.json()))
  expect(manifest.icons.map((i: { sizes: string }) => i.sizes)).toEqual(expect.arrayContaining(['192x192', '512x512']))
  expect(manifest.share_target.action).toBe('/share-target')
  expect(manifest.share_target.method).toBe('POST')
  expect(manifest.share_target.params.files[0].name).toBe('media')

  // Activate service worker.
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await page.reload()
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true)

  // Simulate a mobile OS Share Target POST directly into the page (handled by sw.js -> 303 redirect).
  const pngBase64 = samplePng().toString('base64')
  await page.evaluate(b64 => {
    const raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
    const file = new File([raw], 'shared-chat.png', { type: 'image/png' })
    const dt = new DataTransfer()
    dt.items.add(file)
    const form = document.createElement('form')
    form.method = 'POST'
    form.action = '/share-target'
    form.enctype = 'multipart/form-data'
    for (const [name, value] of [
      ['title', 'Shared harassment'],
      ['text', 'Friend: hello\nAbuser: Send 5000 tk on bkash or I will leak your photos'],
      ['url', 'https://example.test/post/99'],
    ]) {
      const input = document.createElement('input')
      input.type = 'hidden'; input.name = name; input.value = value
      form.appendChild(input)
    }
    const fileInput = document.createElement('input')
    fileInput.type = 'file'; fileInput.name = 'media'
    fileInput.files = dt.files
    form.appendChild(fileInput)
    document.body.appendChild(form)
    form.submit()
  }, pngBase64)

  await page.waitForURL(/#capture-tool/)
  await page.getByRole('button', { name: 'English', exact: true }).click()
  await expect(page.getByTestId('shared-banner')).toBeVisible()
  await expect(page.locator('#studio-page-url')).toHaveValue('https://example.test/post/99')
  await expect(page.getByTestId('studio-canvas')).toBeVisible()
  await expect(page.getByRole('button', { name: /Sextortion/, pressed: true }).first()).toBeVisible()

  // Confirm shared evidence never entered CacheStorage.
  const cached = await page.evaluate(async () => {
    const names = await caches.keys()
    const urls = await Promise.all(names.map(async n => (await (await caches.open(n)).keys()).map(r => new URL(r.url).pathname)))
    return urls.flat()
  })
  expect(cached.some(p => p.includes('share-target'))).toBe(false)
  await context.close()
})

test('standalone web capture studio detects abuse, reports no-abuse plainly, blurs bystanders, and requires approval before sealing', async ({ page }) => {
  await english(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Capture Tool' }).click()

  // Everyday harmless text -> plain no-abuse message, never invents a match.
  await page.locator('#studio-paste-text').fill('Alice: Meeting at 4pm tomorrow?\nBob: Yes, see you in the library.')
  await page.getByRole('button', { name: 'Check pasted text' }).click()
  await expect(page.getByTestId('studio-no-abuse')).toBeVisible()

  // Load a screenshot and draw a manual bystander blur box.
  await page.locator('#studio-shot').setInputFiles({
    name: 'evidence-shot.png',
    mimeType: 'image/png',
    buffer: samplePng(),
  })
  const canvas = page.getByTestId('studio-canvas')
  await expect(canvas).toBeVisible()
  const box = (await canvas.boundingBox())!
  await page.mouse.move(box.x + 20, box.y + 20)
  await page.mouse.down()
  await page.mouse.move(box.x + 110, box.y + 85)
  await page.mouse.up()
  await expect(page.getByTestId('studio-blur-count')).toHaveText('1')

  // Undo & Redo work.
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(page.getByTestId('studio-blur-count')).toHaveText('0')
  await page.getByRole('button', { name: 'Redo' }).click()
  await expect(page.getByTestId('studio-blur-count')).toHaveText('1')

  // Seal form is hidden until explicit victim approval checkbox is checked.
  await expect(page.getByRole('button', { name: 'Seal approved evidence to case' })).toHaveCount(0)
  await page.locator('#studio-approve').check()
  const clientHash = await page.getByTestId('studio-hash').innerText()
  expect(clientHash).toMatch(/^[a-f0-9]{64}$/)

  await page.locator('#studio-complaint-id').fill(DEMO_ID)
  await page.locator('#studio-passphrase').fill(DEMO_PHRASE)
  await page.getByRole('button', { name: 'Seal approved evidence to case' }).click()
  await expect(page.getByText(/Evidence sealed\. The server SHA-256 hash matches|already sealed/)).toBeVisible()
})

test('witness portal displays limited ongoing case status and seals approved witness evidence', async ({ page, request }) => {
  // Register and onboard a citizen via API to create a fresh case and invite a witness.
  const email = `witness-e2e-${randomUUID()}@example.test`
  const password = randomUUID()
  const reg = await request.post(`${API_BASE}/citizens/register`, { data: { email, password } })
  expect(reg.ok()).toBeTruthy()
  const { token: citizenToken } = await reg.json()
  const headers = { Authorization: `Bearer ${citizenToken}` }

  const digits = String(Date.now()).slice(-10)
  const pdfScript = `from reportlab.pdfgen.canvas import Canvas
import io, sys
out = io.BytesIO()
c = Canvas(out)
c.drawString(30, 760, 'Name: Witness E2E Owner')
c.drawString(30, 740, 'DOB: 01/02/2000')
c.drawString(30, 720, 'NID: ' + sys.argv[1])
c.save()
sys.stdout.buffer.write(out.getvalue())`
  const nidPdf = execFileSync(process.env.E2E_PYTHON || 'python', ['-c', pdfScript, digits])
  const ext = await request.post(`${API_BASE}/citizens/onboarding/nid/extract`, {
    headers,
    multipart: { file: { name: 'nid.pdf', mimeType: 'application/pdf', buffer: nidPdf } },
  })
  expect(ext.ok()).toBeTruthy()
  const comp = await request.post(`${API_BASE}/citizens/onboarding/complete`, {
    headers,
    data: {
      document_id: (await ext.json()).document_id,
      confirmed_nid: digits,
      full_name: 'Witness E2E Owner',
      date_of_birth: '2000-02-01',
      phone: '01700000099',
      district: 'Dhaka',
    },
  })
  expect(comp.ok()).toBeTruthy()

  const created = await request.post(`${API_BASE}/citizens/cases`, {
    headers,
    data: {
      title: 'Witness Evidence E2E Case',
      description: 'Private victim description that must never appear on the witness portal.',
      targeted_person: true,
      safety_signals: [],
    },
  })
  expect(created.ok()).toBeTruthy()
  const { complaint_id } = await created.json()

  const inv = await request.post(`${API_BASE}/citizens/cases/${complaint_id}/witnesses`, {
    headers,
    data: { label: 'Bystander friend', relationship: 'Saw comments' },
  })
  expect(inv.ok()).toBeTruthy()
  const { witness_token } = await inv.json()

  // Open Witness Portal in browser.
  await english(page)
  await page.getByRole('navigation').getByRole('button', { name: 'Witness' }).click()
  await page.locator('#witness-token').fill(witness_token)
  await page.getByRole('button', { name: 'Open invitation' }).click()

  // Verify limited ongoing status is visible, while victim's private narrative & email stay hidden.
  await expect(page.getByTestId('witness-status-chip')).toHaveText('Submitted')
  await expect(page.locator('body')).not.toContainText('Private victim description')
  await expect(page.locator('body')).not.toContainText(email)

  // Submit statement first, then upload witness evidence with explicit approval.
  await page.locator('#witness-statement').fill('I saw the abusive comments live and saved a screenshot.')
  await page.locator('[name=truth]').check()
  await page.getByRole('button', { name: 'Submit statement' }).click()
  await expect(page.getByRole('status')).toContainText('preserved')

  await page.locator('#witness-evidence-file').setInputFiles({
    name: 'witness-capture.png',
    mimeType: 'image/png',
    buffer: samplePng(),
  })
  await page.locator('.witness-evidence input[name=approved]').check()
  await page.getByRole('button', { name: 'Seal approved evidence' }).click()
  await expect(page.getByTestId('witness-evidence-notice')).toContainText('Witness evidence has been sealed')
  await expect(page.getByTestId('witness-evidence-list')).toContainText('witness-capture.png')
})
