import { test, expect, chromium, type BrowserContext, type Page, type Request, type Worker } from '@playwright/test'
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

// Loads the real extension into Edge or Chrome and drives it end to end against fictional
// pages. Automation cannot click the toolbar button, which is what grants activeTab, so
// only the temporary copy used here gets host access; the shipped manifest is unchanged
// (apps/extension/tests/package.test.mjs checks it has no host permissions).

const EXTENSION_ID = 'immjbfaeopgenoeipakjccnnjngaolnp'
const SITE = 'https://social.example.test'
const WEB = 'http://127.0.0.1:5179'
const API = 'http://127.0.0.1:8019'
const PAGE_STYLE = '<style>body{font:17px "Nirmala UI","Noto Sans Bengali",sans-serif;margin:0;padding:16px 24px;background:#fff;color:#111}.chat{list-style:none;padding:0;max-width:720px;margin:0}.message{border:1px solid #bbb;border-radius:10px;padding:8px 14px;margin:8px 0}.message a{font-weight:700;color:#1a4fa0;text-decoration:none}.message p{margin:3px 0 0}.avatar{float:left;margin:2px 10px 0 0;border-radius:50%}</style>'
// A fictional profile picture: an inline image, so the page makes no network request for it.
const AVATAR = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36"><rect width="36" height="36" fill="#e7b98f"/><circle cx="18" cy="14" r="7" fill="#5b3a29"/><rect x="7" y="24" width="22" height="12" rx="6" fill="#2f6db5"/></svg>')}`
const chat = (title: string, rows: [string, string, string][]) => `<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>${title}</title>${PAGE_STYLE}</head><body><ul class="chat">${rows.map(([slug, name, text]) => `<li class="message"><img class="avatar" src="${AVATAR}" width="36" height="36" alt=""><a href="/people/${slug}">${name}</a><p>${text}</p></li>`).join('')}</ul></body></html>`

// A drawn, fictional face (no real person), shared as a photo in a post.
const FACE = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="240" height="240"><rect width="128" height="128" fill="#c8d7e6"/><ellipse cx="64" cy="63" rx="30" ry="41" fill="#e0ac87"/><path d="M30 42 A34 28 0 0 1 98 42 Z" fill="#322319"/><ellipse cx="52" cy="56" rx="6" ry="4" fill="#fff"/><ellipse cx="76" cy="56" rx="6" ry="4" fill="#fff"/><circle cx="52.5" cy="56" r="3.5" fill="#3c281e"/><circle cx="76.5" cy="56" r="3.5" fill="#3c281e"/><path d="M45 47 L58 45 M70 45 L83 47" stroke="#3c281e" stroke-width="3"/><path d="M64 60 L59 76 L67 77 Z" fill="#c88c69"/><path d="M54 82 Q64 92 74 82" stroke="#963c3c" stroke-width="3" fill="none"/><rect x="50" y="100" width="28" height="28" fill="#e0ac87"/><rect x="20" y="112" width="88" height="16" fill="#285aa0"/></svg>')}`

const FIXTURES: Record<string, string> = {
  '/photo': `<!doctype html><html lang="bn"><head><meta charset="utf-8"><title>Fictional photo post</title>${PAGE_STYLE}</head><body><ul class="chat"><li class="message"><a href="/people/fictional.abuser">Fictional Abuser</a><p>এই ছবি সবাইকে পাঠিয়ে দেব</p><img src="${FACE}" width="240" height="240" alt="" style="display:block;margin-top:8px"></li><li class="message"><a href="/people/nadia.r">Nadia Rahman</a><p>ভাই এটা মুছে দাও</p></li></ul></body></html>`,
  '/thread': chat('Fictional group chat', [
    ['nadia.r', 'Nadia Rahman', 'কাল ক্লাসে দেখা হবে'],
    ['tanvir.a', 'Tanvir Ahmed', 'ঠিক আছে, আমি নোট নিয়ে আসব'],
    ['fictional.abuser', 'Fictional Abuser', '২০ হাজার টাকা বিকাশে পাঠা'],
    ['fictional.abuser', 'Fictional Abuser', 'নাহলে তোর ছবি ভাইরাল করে দেব'],
    ['sumaiya.k', 'Sumaiya K', 'কেউ ওকে রিপোর্ট করো'],
    ['fictional.abuser', 'Fictional Abuser', 'রাস্তায় পেলে তোকে মেরে ফেলব'],
    ['rafi.i', 'Rafi Islam', 'ভাই এসব বন্ধ করো'],
    ['fictional.abuser', 'Fictional Abuser', 'ওর নম্বর 01712345678 সবাই কল দে'],
    ['mitu.d', 'Mitu Das', 'আমি অ্যাডমিনকে জানাচ্ছি'],
  ]),
  '/quiet': chat('Fictional class chat', [
    ['nadia.r', 'Nadia Rahman', 'কাল ক্লাসে দেখা হবে'],
    ['tanvir.a', 'Tanvir Ahmed', 'I will bring the notes tomorrow'],
    ['sumaiya.k', 'Sumaiya K', 'ধন্যবাদ, ভালো থেকো'],
    ['rafi.i', 'Rafi Islam', 'See you at the library'],
  ]),
  '/area': '<!doctype html><html><head><meta charset="utf-8"><title>Fictional incident</title></head>'
    + '<body style="background:#700;color:#fff;font:28px Arial">OUTSIDE CROP HEADER'
    + '<main id="keep" style="position:absolute;top:120px;left:100px;width:900px;height:180px;'
    + 'box-sizing:border-box;padding:24px;background:#fff;color:#111">'
    + '<div>Send me Tk 5,000 by tonight or I&#39;ll share your private picture.</div>'
    + '<div style="margin-top:32px">Please stop messaging me.</div></main></body></html>',
  // Text exists only as pixels, as in canvas-based apps or screenshots posted as images.
  '/canvas': `<!doctype html><html><head><meta charset="utf-8"><title>Fictional image post</title><style>body{margin:0;padding:20px;background:#fff}</style></head><body><canvas id="c" width="1100" height="330"></canvas><script>
const c = document.getElementById('c').getContext('2d'); c.fillStyle = '#fff'; c.fillRect(0, 0, 1100, 330); c.fillStyle = '#111';
c.font = '30px "Segoe UI", Arial, sans-serif'; c.fillText('Fictional Abuser: I will kill you tomorrow', 20, 60); c.fillText('Nadia: please stop this', 20, 130);
c.font = '34px "Nirmala UI", sans-serif'; c.fillText('Fictional Abuser: তোকে মেরে ফেলব', 20, 210); c.fillText('Rafi: আমি রিপোর্ট করছি', 20, 290);
</script></body></html>`,
}

let context: BrowserContext
let worker: Worker
let extensionDir: string
let profileDir: string
let netLog: string
const requests: { url: string; method: string; at: number }[] = []

function testCopyOfExtension() {
  const dir = mkdtempSync(join(tmpdir(), 'obhijoghub-extension-'))
  cpSync(fileURLToPath(new URL('../../extension', import.meta.url)), dir, { recursive: true, filter: source => !/[\\/]tests([\\/]|$)/.test(source) })
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8'))
  manifest.host_permissions = ['<all_urls>']
  writeFileSync(join(dir, 'manifest.json'), JSON.stringify(manifest))
  return dir
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async () => {
  extensionDir = testCopyOfExtension()
  profileDir = mkdtempSync(join(tmpdir(), 'obhijoghub-extension-profile-'))
  netLog = join(profileDir, 'netlog.json')
  const channel = process.env.E2E_BROWSER_CHANNEL || undefined
  // Branded Google Chrome 137+ ignores --load-extension. It still loads an unpacked extension through
  // its debugging protocol (Extensions.loadUnpacked), which needs --enable-unsafe-extension-debugging.
  const viaProtocol = channel?.startsWith('chrome') ?? false
  context = await chromium.launchPersistentContext(profileDir, {
    channel,
    headless: true,
    viewport: { width: 1280, height: 900 },
    // Playwright passes --disable-extensions unless told not to; --load-extension overrides it, the protocol does not.
    ignoreDefaultArgs: viaProtocol ? ['--disable-extensions'] : undefined,
    // The browser's own network log records every request, including those from extension workers
    // that Playwright's request events do not report.
    args: [
      ...(viaProtocol ? ['--enable-unsafe-extension-debugging'] : [`--disable-extensions-except=${extensionDir}`, `--load-extension=${extensionDir}`]),
      `--log-net-log=${netLog}`, '--net-log-capture-mode=Default',
    ],
  })
  // Not needed when the worker is already running; never leave it to fail when the browser closes.
  const started = context.waitForEvent('serviceworker')
  started.catch(() => {})
  if (viaProtocol) {
    const session = await context.browser()!.newBrowserCDPSession()
    const { id } = await session.send('Extensions.loadUnpacked' as never, { path: extensionDir } as never) as { id: string }
    expect(id).toBe(EXTENSION_ID)
  }
  worker = context.serviceWorkers()[0] || await started
  expect(worker.url()).toBe(`chrome-extension://${EXTENSION_ID}/background.js`)
  await context.route(`${SITE}/**`, route => route.fulfill({
    contentType: 'text/html; charset=utf-8', body: FIXTURES[new URL(route.request().url()).pathname] || 'not found',
  }))
  context.on('request', (request: Request) => requests.push({ url: request.url(), method: request.method(), at: Date.now() }))
})

test.afterAll(async () => {
  await context?.close()
  for (const dir of [extensionDir, profileDir]) if (dir) rmSync(dir, { recursive: true, force: true })
})

function captureActive(area?: { instructions: string; cancelLabel: string }) {
  // The same function the popup calls after the user's click.
  return worker.evaluate(async ({ url, area }) => {
    const g = globalThis as unknown as {
      chrome: { tabs: { query: (q: object) => Promise<{ id: number }[]> } };
      captureTab: (id: number, area?: { instructions: string; cancelLabel: string }) =>
        Promise<{ ok: boolean; canceled?: boolean; id?: string }>;
    }
    const [tab] = await g.chrome.tabs.query({ active: true, currentWindow: true, url: url + '/*' })
    return g.captureTab(tab.id, area)
  }, { url: SITE, area })
}

async function capture(path: string, prepare?: (page: Page) => Promise<void>) {
  const page = await context.newPage()
  await page.goto(SITE + path)
  if (prepare) await prepare(page)
  await page.bringToFront()
  const opened = context.waitForEvent('page', p => p.url().startsWith(`chrome-extension://${EXTENSION_ID}/review.html`))
  await captureActive()
  const review = await opened
  await review.waitForLoadState('domcontentloaded')
  return { page, review }
}

const leftDevice = (since: number) => requests.filter(r => r.at >= since && !/^(chrome-extension|data|blob):/.test(r.url) && !r.url.startsWith(SITE))

test('captures a chat, suggests abuse, blurs, and hands only approved evidence to the web app', async () => {
  const started = Date.now()
  const { page, review } = await capture('/thread')
  await expect(review.locator('html')).toHaveAttribute('lang', 'bn')
  await expect(review.locator('#status')).toContainText('টি মেসেজে হয়রানির লক্ষণ')
  if (process.env.E2E_SCREENSHOTS) await review.screenshot({ path: join(process.env.E2E_SCREENSHOTS, 'review-bn.png'), fullPage: true })
  await review.locator('#lang').click()
  await expect(review.locator('html')).toHaveAttribute('lang', 'en')
  await expect(review.locator('#status')).toContainText('4 message(s) may be abusive')
  const resultsMs = Number(await review.locator('body').getAttribute('data-results-ms'))
  test.info().annotations.push({ type: 'page-text results (ms)', description: String(resultsMs) })
  expect(resultsMs).toBeLessThan(5000)

  const card = (text: string) => review.locator('article.msg', { has: review.locator(`textarea:text-is("${text}")`) })
  // "Likely" comes from the word lists; the text model may add "possible" types for the victim to confirm,
  // such as a threat in "or I will make your photo viral".
  const threat = review.locator('article.msg').filter({ has: review.locator('.chip.likely', { hasText: 'Threats' }) })
  await expect(threat).toHaveCount(1)
  const modelThreat = review.locator('article.msg').filter({ has: review.locator('.chip:not(.likely)', { hasText: 'Threats' }) })
  await expect(modelThreat.locator('textarea')).toHaveValue('নাহলে তোর ছবি ভাইরাল করে দেব')
  await expect(threat.locator('textarea')).toHaveValue('রাস্তায় পেলে তোকে মেরে ফেলব')
  await expect(threat.locator('.badge')).toHaveText('Likely abuse')
  await expect(threat.locator('strong').first()).toHaveText('Fictional Abuser')
  await expect(threat.locator('input[type=url]')).toHaveCount(0)
  await expect(review.locator('article.msg').filter({ has: review.locator('.chip', { hasText: 'Sextortion' }) })).toHaveCount(2)
  await expect(review.locator('article.msg').filter({ has: review.locator('.chip', { hasText: 'Doxxing' }) })).toHaveCount(1)
  await expect(card('কাল ক্লাসে দেখা হবে')).toHaveCount(0)
  await expect(review.locator('#others-title')).toHaveText('Other messages on the page (5)')
  await expect(review.locator('#context-list li')).toHaveCount(5)
  await expect(review.locator('#fact-url')).toHaveText(`${SITE}/thread`)

  // Other people are hidden by default: their names and profile pictures in the picture, their names in the text.
  await expect(review.locator('#hide-others')).toBeChecked()
  await expect(review.locator('#hide-others-text')).toContainText('(5 on the page)')
  await expect(review.locator('#context-list li').first()).toHaveText('Hidden person #1: কাল ক্লাসে দেখা হবে')
  const avatarPixels = async () => {
    const box = (await page.locator('.avatar').first().boundingBox())!
    return review.evaluate(([x, y, w, h]) => {
      const c = document.getElementById('canvas') as HTMLCanvasElement
      const s = c.width / 1280 // the captured page's viewport width
      const d = c.getContext('2d')!.getImageData(Math.round(x * s), Math.round(y * s), Math.round(w * s), Math.round(h * s)).data
      return new Set(Array.from({ length: d.length / 4 }, (_, i) => `${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]}`)).size
    }, [box.x + 6, box.y + 6, box.width - 12, box.height - 12])
  }
  const hiddenColours = await avatarPixels()
  await review.locator('#hide-others').uncheck()
  await expect(review.locator('#context-list li').first()).toHaveText('Nadia Rahman: কাল ক্লাসে দেখা হবে')
  const shownColours = await avatarPixels()
  // Pixelated: the face becomes a few flat blocks instead of its own shapes and colours.
  expect(hiddenColours).toBeLessThan(shownColours)
  expect(hiddenColours).toBeLessThanOrEqual(9) // at most 3 × 3 flat blocks over a 36 px picture
  await review.locator('#hide-others').check()
  test.info().annotations.push({ type: 'built-in FaceDetector in this browser', description: String(await review.evaluate(() => 'FaceDetector' in self)) })

  // Blur a bystander's name, then undo and redo it.
  const canvas = review.locator('#canvas')
  await canvas.scrollIntoViewIfNeeded()
  const shown = (await canvas.boundingBox())!
  const width = await canvas.evaluate(c => (c as HTMLCanvasElement).width)
  const ratio = shown.width / width
  const name = (await page.locator('.message a').first().boundingBox())!
  await review.mouse.move(shown.x + (name.x - 4) * ratio, shown.y + (name.y - 4) * ratio)
  await review.mouse.down()
  await review.mouse.move(shown.x + (name.x + name.width + 6) * ratio, shown.y + (name.y + name.height + 6) * ratio, { steps: 4 })
  await review.mouse.up()
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 1')
  await review.locator('#undo').click()
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 0')
  await review.locator('#redo').click()
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 1')

  // Approval is needed, and any change after preparing clears it.
  await review.locator('#prepare').click()
  await expect(review.locator('#package-hash')).toHaveText(/^[0-9a-f]{64}$/)
  await expect(review.locator('#send')).toBeDisabled()
  await review.locator('#approve').check()
  await expect(review.locator('#send')).toBeEnabled()
  await review.locator('#undo').click()
  await expect(review.locator('#send')).toBeDisabled()
  await expect(review.locator('#package-status')).toContainText('Something changed')
  await review.locator('#redo').click()
  await review.locator('#prepare').click()
  await expect(review.locator('#package')).toBeVisible()
  await expect(review.locator('#package-hash')).toHaveText(/^[0-9a-f]{64}$/)
  const approvedHash = (await review.locator('#package-hash').textContent())!.trim()
  await review.locator('#approve').check()
  await expect(review.locator('input[name=target][value=local]')).toBeChecked()
  await expect(review.locator('#local-url')).toHaveValue('http://localhost:5173')
  await review.locator('#local-url').fill(WEB)

  // Until the victim sends, nothing has left the device.
  expect(leftDevice(started)).toEqual([])
  const sentAt = Date.now()
  let transferUrl = ''
  const opened = context.waitForEvent('page', p => { transferUrl = p.url(); return p.url().startsWith(WEB) })
  await review.locator('#send').click()
  const web = await opened
  expect(transferUrl).toMatch(/#capture=[A-Za-z0-9_-]{43}$/)
  const transferId = transferUrl.split('#capture=')[1]
  await expect(web.getByTestId('capture-hash')).toHaveText(approvedHash)
  expect(web.url()).toBe(`${WEB}/#capture`)
  await expect(web.locator('.capture-messages').first()).toContainText('রাস্তায় পেলে তোকে মেরে ফেলব')
  await expect(web.locator('.capture-messages').first()).not.toContainText('/people/fictional.abuser')
  const metadata = await web.locator('img.capture-preview').evaluate(async image =>
    new TextDecoder().decode(await (await fetch((image as HTMLImageElement).src)).arrayBuffer()))
  expect(metadata).not.toContain('"profile_link"')
  await expect(web.getByRole('link', { name: /Section 503|ধারা ৫০৩/ })).toHaveAttribute(
    'href', 'https://bdlaws.minlaw.gov.bd/act-11/section-3564.html',
  )
  // Bystanders' names never reach the web app.
  await expect(web.locator('.capture-import')).toContainText(/(লুকানো ব্যক্তি|Hidden person) #1/)
  for (const name of ['Nadia Rahman', 'Tanvir Ahmed', 'Sumaiya K', 'Rafi Islam', 'Mitu Das']) await expect(web.locator('body')).not.toContainText(name)
  // The web page requests the public catalog without any case or capture data.
  const catalog = requests.filter(r => r.at >= sentAt && r.url.startsWith(API))
  expect(catalog.map(r => ({ method: r.method, url: r.url }))).toEqual([
    { method: 'GET', url: API + '/api/v1/support/legal-references' },
  ])

  await web.locator('#capture-complaint').fill('OBH-EXTENSION-DEMO')
  await web.locator('#capture-passphrase').fill('six fictional words for extension tests')
  await web.locator('input[name=approved]').check()
  await web.locator('.capture-import button.primary').click()
  await expect(web.getByTestId('sealed-hash')).toHaveText(approvedHash)
  if (process.env.E2E_SCREENSHOTS) await web.screenshot({ path: join(process.env.E2E_SCREENSHOTS, 'web-sealed.png'), fullPage: true })
  const toApi = requests.filter(r => r.at >= sentAt && r.url.startsWith(API) && r.method !== 'OPTIONS')
  expect(toApi.map(r => `${r.method} ${new URL(r.url).pathname}`)).toEqual([
    'GET /api/v1/support/legal-references', 'POST /api/v1/evidence/upload',
  ])

  // The transfer can be claimed only once, and a page the extension did not open cannot ask at all.
  const again = await web.evaluate(([id, ext]) => new Promise(resolve => {
    const g = globalThis as unknown as { chrome: { runtime: { sendMessage: (e: string, m: object, cb: (r: unknown) => void) => void } } }
    g.chrome.runtime.sendMessage(ext, { type: 'obhijoghub.claim', id }, resolve)
  }), [transferId, EXTENSION_ID])
  expect(again).toEqual({ ok: false, error: 'not_found' })
  expect(await page.evaluate(() => typeof (globalThis as unknown as { chrome?: { runtime?: { sendMessage?: unknown } } }).chrome?.runtime?.sendMessage)).toBe('undefined')
  await page.close(); await review.close(); await web.close()
})

test('selects an area on the page, runs OCR and shows the matching Bangladesh reference', async () => {
  const started = Date.now()
  const page = await context.newPage()
  await page.goto(SITE + '/area')
  await page.bringToFront()
  const area = { instructions: 'Select an area of the page', cancelLabel: 'Cancel' }
  const overlay = page.getByRole('dialog', { name: area.instructions })
  const canceled = captureActive(area)
  await expect(overlay).toBeVisible()
  await expect(captureActive(area)).rejects.toThrow('capture_in_progress')
  await page.keyboard.press('ArrowLeft')
  await page.keyboard.press('Enter')
  await expect(overlay).toBeVisible()
  await page.keyboard.press('Escape')
  expect(await canceled).toEqual({ ok: true, canceled: true })
  await expect(overlay).toHaveCount(0)

  const rectangle = await page.locator('#keep').boundingBox()
  if (!rectangle) throw new Error('Expected the fictional incident area')
  const opened = context.waitForEvent('page', p => p.url().startsWith('chrome-extension://' + EXTENSION_ID + '/review.html#'))
  const captured = captureActive(area)
  await expect(overlay).toBeVisible()
  await expect(overlay).toHaveCSS('cursor', 'crosshair')
  await page.mouse.move(rectangle.x, rectangle.y)
  await page.mouse.down()
  await page.mouse.move(rectangle.x + rectangle.width, rectangle.y + rectangle.height, { steps: 6 })
  await page.mouse.up()
  expect(await captured).toMatchObject({ ok: true })
  await expect(overlay).toHaveCount(0)

  const review = await opened
  await expect(review.locator('body')).toHaveAttribute('data-results-ms', /\d+/)
  if (await review.locator('html').getAttribute('lang') === 'bn') await review.locator('#lang').click()
  await expect(review.locator('#fact-source')).toHaveText('Read from the picture (OCR, on this computer)', { timeout: 60_000 })
  const flagged = review.locator('article.msg').filter({ has: review.locator('.chip', { hasText: 'Sextortion' }) })
  await expect(flagged.first()).toBeVisible()
  const text = await flagged.first().locator('textarea').inputValue()
  expect(text).toMatch(/Tk 5,000/i)
  expect(text).toMatch(/private picture/i)
  await expect(review.locator('body')).not.toContainText('OUTSIDE CROP HEADER')
  const image = await review.locator('#canvas').evaluate((canvas: HTMLCanvasElement) => ({
    width: canvas.width,
    height: canvas.height,
    pixel: [...canvas.getContext('2d')!.getImageData(2, 2, 1, 1).data],
  }))
  expect(image).toEqual({ width: 900, height: 180, pixel: [255, 255, 255, 255] })
  await flagged.first().locator('input.include').check()
  await review.locator('#prepare').click()
  await expect(review.locator('#package')).toBeVisible()
  await review.locator('#approve').check()
  await review.locator('input[name=target][value=local]').check()
  await review.locator('#local-url').fill(WEB)
  expect(leftDevice(started)).toEqual([])
  const openedWeb = context.waitForEvent('page', p => p.url().startsWith(WEB))
  await review.locator('#send').click()
  const web = await openedWeb
  await expect(web.getByRole('heading', { name: /Selected area screenshot|বেছে নেওয়া অংশের স্ক্রিনশট/ })).toBeVisible()
  await expect(web.getByRole('link', { name: /Section 25|ধারা ২৫/ })).toHaveAttribute(
    'href', 'https://bdlaws.minlaw.gov.bd/act-print-1710/section-print-57966.html',
  )
  await expect(web.locator('.capture-messages').first()).toContainText(/private picture/i)
  await expect(web.locator('body')).not.toContainText('OUTSIDE CROP HEADER')
  await page.close(); await review.close(); await web.close()
})

test('reads text from the picture on the device when the page text cannot be read', async () => {
  const started = Date.now()
  const { page, review } = await capture('/canvas')
  await expect(review.locator('#status')).toContainText('may be abusive', { timeout: 60_000 })
  const resultsMs = Number(await review.locator('body').getAttribute('data-results-ms'))
  test.info().annotations.push({ type: 'OCR fallback results (ms)', description: String(resultsMs) })
  await expect(review.locator('#fact-source')).toHaveText('Read from the picture (OCR, on this computer)')
  await expect(review.locator('article.msg').filter({ has: review.locator('.chip', { hasText: 'Threats' }) }).first()).toBeVisible()
  const texts = await review.locator('article.msg textarea').evaluateAll(nodes => nodes.map(n => (n as HTMLTextAreaElement).value))
  test.info().annotations.push({ type: 'OCR flagged text', description: texts.join(' | ') })
  expect(texts.join(' ')).toMatch(/kill you/i)
  // Each line on the picture is its own message, so the Bangla threat is not mixed with a bystander's line.
  const bangla = texts.find(text => text.includes('মেরে ফেলব'))
  expect(bangla).toBeDefined()
  expect(bangla).not.toContain('Nadia')
  expect(texts.length).toBeGreaterThanOrEqual(2)
  expect(leftDevice(started)).toEqual([])
  await page.close(); await review.close()
})

test('says plainly when nothing is found and lets the victim mark messages', async () => {
  const started = Date.now()
  const { page, review } = await capture('/quiet')
  await expect(review.locator('#status')).toContainText('We did not find abusive words on this page')
  await expect(review.locator('article.msg')).toHaveCount(0)
  await expect(review.locator('#flagged')).toContainText('No message is marked yet.')

  await review.locator('#others summary').click()
  await review.locator('#other-list li', { hasText: 'See you at the library' }).getByRole('button', { name: 'Mark as abusive' }).click()
  await expect(review.locator('article.msg .badge')).toHaveText('Marked by you')
  await expect(review.locator('article.msg textarea')).toBeFocused()

  await review.locator('input[name=mode][value=mark]').check()
  const canvas = review.locator('#canvas')
  await canvas.scrollIntoViewIfNeeded()
  const shown = (await canvas.boundingBox())!
  const width = await canvas.evaluate(c => (c as HTMLCanvasElement).width)
  const ratio = shown.width / width
  const row = (await page.locator('.message').nth(1).boundingBox())!
  await review.mouse.move(shown.x + row.x * ratio, shown.y + row.y * ratio)
  await review.mouse.down()
  await review.mouse.move(shown.x + (row.x + row.width) * ratio, shown.y + (row.y + row.height) * ratio, { steps: 4 })
  await review.mouse.up()
  await expect(review.locator('article.msg')).toHaveCount(2, { timeout: 60_000 })
  const boxText = await review.locator('article.msg', { hasText: 'from your box' }).locator('textarea').inputValue()
  test.info().annotations.push({ type: 'box OCR text', description: boxText })
  expect(boxText).toMatch(/notes|tomorrow|Tanvir/i)

  // Control: the extension's content security policy stops its pages from reaching any server.
  const attempt = await review.evaluate(async url => { try { await fetch(url); return 'sent' } catch { return 'blocked' } }, `${API}/api/v1/health`)
  expect(attempt).toBe('blocked')

  // Keyboard drawing works too.
  await review.locator('input[name=mode][value=blur]').check()
  await canvas.focus()
  await review.keyboard.press('Enter')
  for (let i = 0; i < 3; i++) { await review.keyboard.press('Shift+ArrowRight'); await review.keyboard.press('Shift+ArrowDown') }
  await review.keyboard.press('Enter')
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 1')
  await review.keyboard.press('Control+z')
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 0')
  expect(leftDevice(started)).toEqual([])
  await page.close(); await review.close()
})

test('finds faces on the device and blurs them only when the victim asks', async () => {
  const { page, review } = await capture('/photo')
  // The language chosen earlier is remembered; make sure this test reads English.
  await expect(review.locator('#face-status')).not.toBeEmpty()
  if ((await review.locator('html').getAttribute('lang')) === 'bn') await review.locator('#lang').click()
  await expect(review.locator('html')).toHaveAttribute('lang', 'en')
  await expect(review.locator('body')).toHaveAttribute('data-faces', /^[1-9]/, { timeout: 15000 })
  test.info().annotations.push({ type: 'face search (ms)', description: String(await review.locator('body').getAttribute('data-faces-ms')) })
  await expect(review.locator('#face-status')).toContainText('Found 1 face(s)')
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 0')
  await review.locator('#blur-faces').click()
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 1')
  await expect(review.locator('#blur-faces')).toBeDisabled()
  // The face area is now a few flat blocks.
  const box = (await page.locator('img').first().boundingBox())!
  const colours = await review.evaluate(([x, y, w, h]) => {
    const c = document.getElementById('canvas') as HTMLCanvasElement
    const s = c.width / 1280
    const d = c.getContext('2d')!.getImageData(Math.round(x * s), Math.round(y * s), Math.round(w * s), Math.round(h * s)).data
    return new Set(Array.from({ length: d.length / 4 }, (_, i) => `${d[i * 4]},${d[i * 4 + 1]},${d[i * 4 + 2]}`)).size
  }, [box.x + 70, box.y + 60, 100, 110])
  expect(colours).toBeLessThanOrEqual(12)
  await review.keyboard.press('Control+z')
  await expect(review.locator('#blur-count')).toHaveText('Blurred areas: 0')
  await expect(review.locator('#blur-faces')).toBeEnabled()
  await page.close(); await review.close()
})

test('the browser network log shows no request started by the extension', async () => {
  // Runs last: the log is complete only after the browser closes.
  await context.close()
  let raw = readFileSync(netLog, 'utf8').trim()
  if (!raw.endsWith('}')) raw = raw.replace(/,?\s*$/, '') + ']}'
  const log = JSON.parse(raw) as { constants: { logEventTypes: Record<string, number> }; events: { type: number; params?: { url?: string; initiator?: string; method?: string } }[] }
  const start = log.constants.logEventTypes.URL_REQUEST_START_JOB
  const started = log.events.filter(e => e.type === start && e.params?.url).map(e => e.params!)
  // The log works: it holds the web app's upload, which the victim approved in the web app.
  expect(started.some(r => r.url === `${API}/api/v1/evidence/upload` && r.initiator === WEB)).toBe(true)
  const fromExtension = started.filter(r => r.initiator?.startsWith(`chrome-extension://${EXTENSION_ID}`))
  test.info().annotations.push({ type: 'network requests in log', description: String(started.length) })
  expect(fromExtension).toEqual([])
})
