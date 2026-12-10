import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type PointerEvent } from 'react'
import { caseActions, type Credentials } from './api'
import {
  CAPTURE_KEYWORD,
  addTextChunk,
  claimSharedPayload,
  contextFor,
  findFacesOnDevice,
  loadWebDetector,
  parseCaptureShareParams,
  parseConversationLines,
  pixelateRect,
  renderTextCaptureCanvas,
  runWebOcr,
  sha256Hex,
  validHttpUrl,
  type DetectedLabel,
  type FaceBox,
  type Rect,
  type WebDetector,
} from './captureEngine'
import { abuseTypes } from './captureLocales'
import { studioText } from './captureStudioLocales'
import { Form } from './Feedback'
import { problem, ui, type Lang } from './locales'
import PasswordInput from './PasswordInput'

type StudioMessage = {
  id: string
  position: number
  text: string
  author: string
  profileLink: string
  source: 'text' | 'ocr' | 'manual'
  ocrConfidence?: number
  rect: Rect | null
  labels: DetectedLabel[]
  included: boolean
  manual: boolean
}

type Prepared = {
  bytes: Uint8Array
  sha256: string
  blurredCount: number
}

const ALL_ABUSE_KEYS = Object.keys(abuseTypes)

export default function CaptureStudio({
  lang,
  defaultCredentials,
}: {
  lang: Lang
  defaultCredentials?: Credentials | null
}) {
  const t = studioText[lang]
  const [detector, setDetector] = useState<WebDetector | null>(null)
  const [sharedNotice, setSharedNotice] = useState(false)
  const [pageUrl, setPageUrl] = useState('')
  const [profileUrl, setProfileUrl] = useState('')
  const [pastedText, setPastedText] = useState('')
  const [imageEl, setImageEl] = useState<HTMLImageElement | null>(null)
  const [imageName, setImageName] = useState('')
  const [messages, setMessages] = useState<StudioMessage[]>([])
  const [analysedOnce, setAnalysedOnce] = useState(false)
  const [contextCount, setContextCount] = useState(4)
  const [excludedContext, setExcludedContext] = useState<Set<string>>(new Set())
  const [hideBystanders, setHideBystanders] = useState(true)

  const [mode, setMode] = useState<'blur' | 'mark'>('blur')
  const [blurs, setBlurs] = useState<Rect[]>([])
  const [redoStack, setRedoStack] = useState<Rect[]>([])
  const [faces, setFaces] = useState<FaceBox[]>([])
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null)
  const [dragCurrent, setDragCurrent] = useState<{ x: number; y: number } | null>(null)

  const [ocrStatus, setOcrStatus] = useState('')
  const [ocrBusy, setOcrBusy] = useState(false)
  const [faceStatus, setFaceStatus] = useState('')
  const [faceBusy, setFaceBusy] = useState(false)

  const [manualSender, setManualSender] = useState('')
  const [manualText, setManualText] = useState('')

  const [approved, setApproved] = useState(false)
  const [prepared, setPrepared] = useState<Prepared | null>(null)
  const [sealBusy, setSealBusy] = useState(false)
  const [sealError, setSealError] = useState<unknown>(null)
  const [sealed, setSealed] = useState<{ sha256: string; duplicate: boolean } | null>(null)
  const [discarded, setDiscarded] = useState(false)

  const canvasRef = useRef<HTMLCanvasElement>(null)
  const objectUrlRef = useRef<string | null>(null)

  const invalidateApproval = useCallback(() => {
    setApproved(false)
    setPrepared(null)
    setSealed(null)
    setSealError(null)
  }, [])

  useEffect(() => {
    let live = true
    loadWebDetector().then(det => { if (live) setDetector(det) })
    return () => {
      live = false
      if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    }
  }, [])

  const loadImageFile = useCallback((file: File) => {
    if (!/^image\/(png|jpeg|jpg|webp)$/i.test(file.type || '')) return
    if (objectUrlRef.current) URL.revokeObjectURL(objectUrlRef.current)
    const url = URL.createObjectURL(file)
    objectUrlRef.current = url
    const img = new Image()
    img.onload = () => {
      setImageEl(img)
      setImageName(file.name || 'capture.png')
      setBlurs([])
      setRedoStack([])
      setFaces([])
      setOcrStatus('')
      setFaceStatus('')
      setDiscarded(false)
      invalidateApproval()
    }
    img.src = url
  }, [invalidateApproval])

  const analyseParsedMessages = useCallback(async (
    items: { id: string; text: string; author?: string; source: 'text' | 'ocr' | 'manual'; ocrConfidence?: number; rect?: Rect | null }[],
    profileFallback: string,
  ) => {
    const det = detector || await loadWebDetector()
    setDetector(det)
    const analysed = det.analyseConversation(items)
    const byId = new Map(analysed.map(r => [r.id, r.labels]))
    const next: StudioMessage[] = items.map((item, idx) => {
      const labels = byId.get(item.id) || []
      const hasLikely = labels.some(l => l.level === 'likely')
      return {
        id: item.id,
        position: idx + 1,
        text: item.text,
        author: item.author || '',
        profileLink: profileFallback,
        source: item.source,
        ocrConfidence: item.ocrConfidence,
        rect: item.rect ?? null,
        labels,
        // Low-confidence "possible" detections remain unchecked until victim confirms.
        included: hasLikely,
        manual: item.source === 'manual',
      }
    })
    setMessages(next)
    setExcludedContext(new Set())
    setAnalysedOnce(true)
    invalidateApproval()
  }, [detector, invalidateApproval])

  // Receive content from PWA Web Share Target (#capture-tool?share=<id> or ?url=&text=).
  useEffect(() => {
    const params = parseCaptureShareParams()
    let live = true
    async function receive() {
      if (params.shareId) {
        const payload = await claimSharedPayload(params.shareId)
        if (!live || !payload) return
        setSharedNotice(true)
        if (payload.url) setPageUrl(payload.url)
        const combinedText = [payload.title, payload.text].filter(Boolean).join('\n').trim()
        if (combinedText) {
          setPastedText(combinedText)
          const parsed = parseConversationLines(combinedText)
          if (parsed.length) {
            await analyseParsedMessages(parsed.map(p => ({ ...p, source: 'text' })), '')
          }
        }
        if (payload.file) loadImageFile(payload.file)
        return
      }
      if (params.url || params.text || params.title) {
        setSharedNotice(true)
        if (params.url) setPageUrl(params.url)
        const combinedText = [params.title, params.text].filter(Boolean).join('\n').trim()
        if (combinedText) {
          setPastedText(combinedText)
          const parsed = parseConversationLines(combinedText)
          if (parsed.length) {
            await analyseParsedMessages(parsed.map(p => ({ ...p, source: 'text' })), '')
          }
        }
      }
    }
    void receive()
    return () => { live = false }
  }, [analyseParsedMessages, loadImageFile])

  // Clipboard paste support for screenshots.
  useEffect(() => {
    const onPaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items
      if (!items) return
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const file = item.getAsFile()
          if (file) {
            event.preventDefault()
            loadImageFile(file)
            break
          }
        }
      }
    }
    window.addEventListener('paste', onPaste)
    return () => window.removeEventListener('paste', onPaste)
  }, [loadImageFile])

  // Redraw canvas whenever image, blurs, faces, messages, or drag box change.
  const drawCanvas = useCallback(() => {
    const canvas = canvasRef.current
    if (!canvas || !imageEl) return
    canvas.width = imageEl.naturalWidth
    canvas.height = imageEl.naturalHeight
    const ctx = canvas.getContext('2d')!
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(imageEl, 0, 0)
    for (const rect of blurs) pixelateRect(ctx, rect, 18)

    // Draw face outlines (purple) if detected and not yet blurred.
    ctx.save()
    ctx.lineWidth = Math.max(2, Math.round(canvas.width / 360))
    for (const f of faces) {
      ctx.strokeStyle = '#7c3aed'
      ctx.setLineDash([6, 4])
      ctx.strokeRect(f.x, f.y, f.w, f.h)
    }

    // Draw message detection overlays: red=likely/included, dashed yellow=possible, blue=manual.
    for (const m of messages) {
      if (!m.rect) continue
      const isPossible = !m.manual && m.labels.length > 0 && !m.labels.some(l => l.level === 'likely')
      if (m.manual) {
        ctx.strokeStyle = '#0284c7'
        ctx.setLineDash([])
      } else if (m.included) {
        ctx.strokeStyle = '#dc2626'
        ctx.setLineDash([])
      } else if (isPossible) {
        ctx.strokeStyle = '#d97706'
        ctx.setLineDash([8, 6])
      } else {
        continue
      }
      ctx.strokeRect(m.rect.x, m.rect.y, m.rect.w, m.rect.h)
    }

    // Active drag preview.
    if (dragStart && dragCurrent) {
      const rx = Math.min(dragStart.x, dragCurrent.x)
      const ry = Math.min(dragStart.y, dragCurrent.y)
      const rw = Math.abs(dragCurrent.x - dragStart.x)
      const rh = Math.abs(dragCurrent.y - dragStart.y)
      ctx.strokeStyle = mode === 'blur' ? '#083d43' : '#0284c7'
      ctx.setLineDash([6, 4])
      ctx.strokeRect(rx, ry, rw, rh)
    }
    ctx.restore()
  }, [imageEl, blurs, faces, messages, dragStart, dragCurrent, mode])

  useEffect(() => { drawCanvas() }, [drawCanvas])

  function canvasPoint(event: PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current!
    const box = canvas.getBoundingClientRect()
    return {
      x: ((event.clientX - box.left) * canvas.width) / Math.max(box.width, 1),
      y: ((event.clientY - box.top) * canvas.height) / Math.max(box.height, 1),
    }
  }

  function onCanvasDown(event: PointerEvent<HTMLCanvasElement>) {
    if (!imageEl) return
    event.currentTarget.setPointerCapture(event.pointerId)
    const pt = canvasPoint(event)
    setDragStart(pt)
    setDragCurrent(pt)
  }

  function onCanvasMove(event: PointerEvent<HTMLCanvasElement>) {
    if (!dragStart) return
    setDragCurrent(canvasPoint(event))
  }

  async function onCanvasUp() {
    if (!dragStart || !dragCurrent) return
    const rect: Rect = {
      x: Math.min(dragStart.x, dragCurrent.x),
      y: Math.min(dragStart.y, dragCurrent.y),
      w: Math.abs(dragCurrent.x - dragStart.x),
      h: Math.abs(dragCurrent.y - dragStart.y),
    }
    setDragStart(null)
    setDragCurrent(null)
    if (rect.w < 10 || rect.h < 10) return

    if (mode === 'blur') {
      setBlurs(prev => [...prev, rect])
      setRedoStack([])
      invalidateApproval()
      return
    }

    // Manual mark box: attempt on-device OCR on that region, or add an editable manual entry.
    let extracted = ''
    let ocrConf: number | undefined
    if (imageEl) {
      try {
        setOcrBusy(true)
        const parts = await runWebOcr(imageEl, rect, true)
        extracted = parts.map(p => p.text).join(' ').trim()
        ocrConf = parts[0]?.confidence
      } catch {
        // User can type text manually if OCR is unavailable.
      } finally {
        setOcrBusy(false)
      }
    }
    const det = detector || await loadWebDetector()
    setDetector(det)
    const id = `manual-${Date.now()}`
    const detected = extracted
      ? det.analyseConversation([{ id, text: extracted, source: 'ocr', ocrConfidence: ocrConf }])[0]?.labels || []
      : []
    setMessages(prev => [
      ...prev,
      {
        id,
        position: prev.length + 1,
        text: extracted,
        author: '',
        profileLink: profileUrl,
        source: 'manual',
        ocrConfidence: ocrConf,
        rect,
        labels: detected,
        included: true,
        manual: true,
      },
    ])
    setAnalysedOnce(true)
    invalidateApproval()
  }

  async function handleRunOcr() {
    if (!imageEl || ocrBusy) return
    setOcrBusy(true)
    setOcrStatus(t.ocrRunning)
    try {
      const blocks = await runWebOcr(imageEl)
      if (!blocks.length) {
        setOcrStatus(t.ocrEmpty)
        setAnalysedOnce(true)
        return
      }
      await analyseParsedMessages(
        blocks.map((b, i) => ({
          id: `ocr-${i + 1}`,
          text: b.text,
          source: 'ocr',
          ocrConfidence: b.confidence,
          rect: b.rect,
        })),
        profileUrl,
      )
      setOcrStatus(t.ocrDone)
    } catch {
      setOcrStatus(t.ocrError)
    } finally {
      setOcrBusy(false)
    }
  }

  async function handleFindFaces() {
    if (!imageEl || faceBusy) return
    setFaceBusy(true)
    setFaceStatus(t.facesRunning)
    try {
      const found = await findFacesOnDevice(imageEl)
      setFaces(found)
      setFaceStatus(found.length ? `${found.length} ${t.facesFound}` : t.noFaces)
    } catch {
      setFaceStatus(t.facesError)
    } finally {
      setFaceBusy(false)
    }
  }

  function blurDetectedFaces() {
    if (!faces.length) return
    setBlurs(prev => [...prev, ...faces.map(f => ({ x: f.x, y: f.y, w: f.w, h: f.h }))])
    setRedoStack([])
    setFaces([])
    invalidateApproval()
  }

  async function handleAnalysePasted() {
    const parsed = parseConversationLines(pastedText)
    if (!parsed.length) return
    setDiscarded(false)
    await analyseParsedMessages(parsed.map(p => ({ ...p, source: 'text' })), profileUrl)
  }

  function addManualMessage() {
    const text = manualText.trim()
    if (!text) return
    const id = `manual-${Date.now()}`
    const detected = detector
      ? detector.analyseConversation([{ id, text, author: manualSender.trim(), source: 'manual' }])[0]?.labels || []
      : []
    setMessages(prev => [
      ...prev,
      {
        id,
        position: prev.length + 1,
        text,
        author: manualSender.trim(),
        profileLink: profileUrl,
        source: 'manual',
        rect: null,
        labels: detected,
        included: true,
        manual: true,
      },
    ])
    setManualText('')
    setManualSender('')
    setAnalysedOnce(true)
    setDiscarded(false)
    invalidateApproval()
  }

  const flaggedIds = useMemo(() => messages.filter(m => m.included).map(m => m.id), [messages])
  const contextIds = useMemo(
    () => contextFor(messages.map(m => m.id), flaggedIds, contextCount),
    [messages, flaggedIds, contextCount],
  )
  const contextMessages = useMemo(
    () => messages.filter(m => contextIds.includes(m.id)),
    [messages, contextIds],
  )
  const anyDetectedAbuse = useMemo(
    () => messages.some(m => m.labels.length > 0),
    [messages],
  )

  const toggleLabel = (msgId: string, labelKey: string) => {
    setMessages(prev => prev.map(m => {
      if (m.id !== msgId) return m
      const exists = m.labels.some(l => l.label === labelKey)
      const labels = exists
        ? m.labels.filter(l => l.label !== labelKey)
        : [...m.labels, { label: labelKey, score: 1, level: 'likely' as const, cues: [], by: 'victim' as const }]
      return { ...m, labels, included: true }
    }))
    invalidateApproval()
  }

  // Build final blurred PNG + ObhijogHub-Capture iTXt metadata chunk + client SHA-256.
  async function buildApprovedPackage(): Promise<Prepared | null> {
    const includedMsgs = messages.filter(m => m.included)
    if (!imageEl && !includedMsgs.length && !pastedText.trim()) return null

    // Hide bystander names in context messages if toggle is on.
    const flaggedAuthors = new Set(includedMsgs.map(m => m.author.trim().toLowerCase()).filter(Boolean))
    const hiddenMap = new Map<string, number>()
    const maskAuthor = (author: string) => {
      const clean = author.trim()
      if (!hideBystanders || !clean || flaggedAuthors.has(clean.toLowerCase())) {
        return { sender: clean, sender_hidden: null as number | null }
      }
      const key = clean.toLowerCase()
      if (!hiddenMap.has(key)) hiddenMap.set(key, hiddenMap.size + 1)
      const num = hiddenMap.get(key)!
      return { sender: `[#${num}]`, sender_hidden: num }
    }

    const keptContext = contextMessages.filter(m => !excludedContext.has(m.id))
    const capturedAt = new Date().toISOString()
    const cleanPageUrl = validHttpUrl(pageUrl)

    let outCanvas: HTMLCanvasElement
    if (imageEl) {
      outCanvas = document.createElement('canvas')
      outCanvas.width = imageEl.naturalWidth
      outCanvas.height = imageEl.naturalHeight
      const ctx = outCanvas.getContext('2d')!
      ctx.drawImage(imageEl, 0, 0)
      for (const rect of blurs) pixelateRect(ctx, rect, 18)
    } else {
      outCanvas = renderTextCaptureCanvas(
        includedMsgs.map(m => ({
          sender: m.author,
          text: m.text,
          labels: m.labels.map(l => abuseTypes[l.label]?.[1] || l.label),
        })),
        keptContext.map(m => {
          const masked = maskAuthor(m.author)
          return { sender: masked.sender, text: m.text }
        }),
        { pageUrl: cleanPageUrl || '', capturedAt },
      )
    }

    const blob = await new Promise<Blob>((resolve, reject) =>
      outCanvas.toBlob(b => (b ? resolve(b) : reject(new Error('PNG export failed'))), 'image/png'),
    )
    const rawPng = new Uint8Array(await blob.arrayBuffer())
    const metadata = {
      format: 'obhijoghub-capture-1',
      source: 'web-studio',
      captured_at: capturedAt,
      page_url: cleanPageUrl,
      blurred_areas: blurs.length,
      bystander_areas_blurred: 0,
      detector: { name: 'obhijoghub-web-studio', version: detector?.version || 'web-fallback-1' },
      note: 'Suggested labels were computed on the user device and confirmed by the reporter. A human reviewer must confirm before any legal or formal use.',
      messages: includedMsgs.map(m => ({
        position: m.position,
        text: m.text,
        sender: m.author || null,
        sender_hidden: null,
        profile_link: validHttpUrl(m.profileLink || profileUrl),
        labels: m.labels.map(l => ({
          label: l.label,
          confidence: l.by === 'victim' ? null : l.score,
          level: l.level,
          by: l.by || 'device',
        })),
      })),
      context: keptContext.map(m => {
        const masked = maskAuthor(m.author)
        return {
          position: m.position,
          text: m.text,
          sender: masked.sender || null,
          sender_hidden: masked.sender_hidden,
          profile_link: null,
        }
      }),
    }
    const packed = addTextChunk(rawPng, CAPTURE_KEYWORD, JSON.stringify(metadata))
    const digest = await sha256Hex(packed)
    const result = { bytes: packed, sha256: digest, blurredCount: blurs.length }
    setPrepared(result)
    return result
  }

  async function handleApproveToggle(checked: boolean) {
    setApproved(checked)
    setSealError(null)
    if (!checked) {
      setPrepared(null)
      setSealed(null)
      return
    }
    const pkg = await buildApprovedPackage()
    if (!pkg) {
      setApproved(false)
      setSealError(new Error(t.needContent))
    }
  }

  function handleDownload() {
    if (!approved || !prepared) return
    const url = URL.createObjectURL(new Blob([prepared.bytes as BlobPart], { type: 'image/png' }))
    const a = document.createElement('a')
    a.href = url
    a.download = imageName ? imageName.replace(/\.[^.]+$/, '') + '-approved.png' : 'obhijoghub-approved-evidence.png'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(url), 60000)
  }

  async function handleSealToCase(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!approved) return
    const pkg = prepared || await buildApprovedPackage()
    if (!pkg) return
    const form = new FormData(event.currentTarget)
    const data = new FormData()
    data.set('complaint_id', String(form.get('complaint_id')).trim().toUpperCase())
    data.set('passphrase', String(form.get('passphrase')).trim())
    data.set('approved', 'true')
    const cleanUrl = validHttpUrl(pageUrl)
    if (cleanUrl) data.set('source_url', cleanUrl)
    data.set('file', new File([pkg.bytes as BlobPart], 'obhijoghub-web-capture.png', { type: 'image/png' }))
    setSealBusy(true)
    setSealError(null)
    try {
      const result = await caseActions.upload(data)
      setSealed({ sha256: result.sha256, duplicate: result.duplicate })
    } catch (err) {
      setSealError(err)
    } finally {
      setSealBusy(false)
    }
  }

  function handleDiscard() {
    if (objectUrlRef.current) { URL.revokeObjectURL(objectUrlRef.current); objectUrlRef.current = null }
    setImageEl(null); setImageName(''); setPastedText(''); setPageUrl(''); setProfileUrl('')
    setMessages([]); setBlurs([]); setRedoStack([]); setFaces([]); setAnalysedOnce(false)
    setOcrStatus(''); setFaceStatus(''); setSharedNotice(false)
    invalidateApproval()
    setDiscarded(true)
  }

  const typeLabel = (key: string) => abuseTypes[key]?.[lang === 'bn' ? 0 : 1] || key
  const hasContent = Boolean(imageEl || messages.length || pastedText.trim())

  if (discarded) {
    return (
      <section className="work-panel capture-studio">
        <div className="panel-heading">
          <span className="eyebrow">{t.eyebrow}</span>
          <h1>{t.title}</h1>
        </div>
        <p role="status" className="success-note">{t.discarded}</p>
        <button className="secondary" onClick={() => setDiscarded(false)}>{t.chooseShot}</button>
      </section>
    )
  }

  return (
    <section className="work-panel capture-studio">
      <div className="panel-heading">
        <span className="eyebrow">{t.eyebrow}</span>
        <h1>{t.title}</h1>
        <p>{t.lead}</p>
      </div>

      {sharedNotice && <p role="status" className="success-note" data-testid="shared-banner">{t.sharedBanner}</p>}

      <div
        className="studio-dropzone"
        onDragOver={e => e.preventDefault()}
        onDrop={e => {
          e.preventDefault()
          const file = e.dataTransfer.files?.[0]
          if (file) loadImageFile(file)
        }}
      >
        <label htmlFor="studio-shot">{t.chooseShot}<small>{t.shotHint}</small></label>
        <input
          id="studio-shot"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={e => {
            const file = e.target.files?.[0]
            if (file) loadImageFile(file)
          }}
        />
      </div>

      <div className="studio-meta-grid">
        <div>
          <label htmlFor="studio-page-url">{t.pageUrl}</label>
          <input id="studio-page-url" type="url" value={pageUrl} onChange={e => { setPageUrl(e.target.value); invalidateApproval() }} placeholder="https://..." />
        </div>
        <div>
          <label htmlFor="studio-profile-url">{t.profileUrl}</label>
          <input id="studio-profile-url" type="url" value={profileUrl} onChange={e => { setProfileUrl(e.target.value); invalidateApproval() }} placeholder="https://..." />
        </div>
      </div>

      <div className="studio-paste">
        <label htmlFor="studio-paste-text">{t.pasteLabel}</label>
        <textarea
          id="studio-paste-text"
          rows={5}
          value={pastedText}
          onChange={e => { setPastedText(e.target.value); invalidateApproval() }}
          placeholder={t.pastePlaceholder}
        />
        <div className="capture-actions">
          <button type="button" className="secondary" disabled={!pastedText.trim()} onClick={() => void handleAnalysePasted()}>
            {t.analyseText}
          </button>
        </div>
      </div>

      {imageEl && (
        <div className="studio-canvas-block">
          <div className="studio-toolbar" role="toolbar" aria-label={t.canvasHelp}>
            <button type="button" className={mode === 'blur' ? 'primary' : 'secondary'} aria-pressed={mode === 'blur'} onClick={() => setMode('blur')}>
              {t.modeBlur}
            </button>
            <button type="button" className={mode === 'mark' ? 'primary' : 'secondary'} aria-pressed={mode === 'mark'} onClick={() => setMode('mark')}>
              {t.modeMark}
            </button>
            <button type="button" className="secondary" disabled={ocrBusy} onClick={() => void handleRunOcr()}>
              {ocrBusy ? t.ocrRunning : t.runOcr}
            </button>
            <button type="button" className="secondary" disabled={faceBusy} onClick={() => void handleFindFaces()}>
              {faceBusy ? t.facesRunning : t.findFaces}
            </button>
            {faces.length > 0 && (
              <button type="button" className="primary" onClick={blurDetectedFaces}>
                {t.blurFaces} ({faces.length})
              </button>
            )}
            <button
              type="button"
              className="secondary"
              disabled={!blurs.length}
              onClick={() => {
                setRedoStack(r => [...r, blurs[blurs.length - 1]])
                setBlurs(b => b.slice(0, -1))
                invalidateApproval()
              }}
            >
              {t.undo}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!redoStack.length}
              onClick={() => {
                const next = redoStack[redoStack.length - 1]
                setRedoStack(r => r.slice(0, -1))
                setBlurs(b => [...b, next])
                invalidateApproval()
              }}
            >
              {t.redo}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={!blurs.length}
              onClick={() => { setBlurs([]); setRedoStack([]); invalidateApproval() }}
            >
              {t.clearBlur}
            </button>
          </div>
          <p className="studio-hint">{t.canvasHelp} ({t.blurredCount}: <strong data-testid="studio-blur-count">{blurs.length}</strong>)</p>
          {ocrStatus && <p role="status" className="studio-status">{ocrStatus}</p>}
          {faceStatus && <p role="status" className="studio-status">{faceStatus}</p>}
          <div className="studio-canvas-wrap">
            <canvas
              ref={canvasRef}
              className="studio-canvas"
              data-testid="studio-canvas"
              onPointerDown={onCanvasDown}
              onPointerMove={onCanvasMove}
              onPointerUp={() => void onCanvasUp()}
            />
          </div>
        </div>
      )}

      {analysedOnce && !anyDetectedAbuse && (
        <p role="status" className="warning" data-testid="studio-no-abuse">{t.noAbuse}</p>
      )}

      <div className="studio-messages">
        <h2>{t.messagesTitle}</h2>
        <p className="studio-hint">{t.suggestionNote}</p>
        {messages.length > 0 && (
          <ul className="capture-messages">
            {messages.map(m => {
              const isPossible = !m.manual && m.labels.length > 0 && !m.labels.some(l => l.level === 'likely')
              return (
                <li key={m.id} className={m.included ? 'studio-msg included' : 'studio-msg'}>
                  <div className="studio-msg-head">
                    <label className="check">
                      <input
                        type="checkbox"
                        checked={m.included}
                        onChange={e => {
                          setMessages(prev => prev.map(x => x.id === m.id ? { ...x, included: e.target.checked } : x))
                          invalidateApproval()
                        }}
                      />
                      <span>{t.includeMsg}</span>
                    </label>
                    {m.manual && <span className="status-chip">{t.manualBadge}</span>}
                    {!m.manual && m.labels.some(l => l.level === 'likely') && <span className="status-chip">{t.likelyBadge}</span>}
                    {isPossible && <span className="status-chip possible-chip" data-testid="possible-badge">{t.possibleBadge}</span>}
                    <button
                      type="button"
                      className="secondary studio-small-btn"
                      onClick={() => { setMessages(prev => prev.filter(x => x.id !== m.id)); invalidateApproval() }}
                    >
                      {t.removeBtn}
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    aria-label={t.manualInput}
                    value={m.text}
                    onChange={e => {
                      const val = e.target.value
                      setMessages(prev => prev.map(x => x.id === m.id ? { ...x, text: val } : x))
                      invalidateApproval()
                    }}
                  />
                  <div className="studio-chip-row">
                    {ALL_ABUSE_KEYS.map(key => {
                      const hit = m.labels.find(l => l.label === key)
                      return (
                        <button
                          key={key}
                          type="button"
                          className={hit ? 'studio-type-chip active' : 'studio-type-chip'}
                          aria-pressed={Boolean(hit)}
                          onClick={() => toggleLabel(m.id, key)}
                        >
                          {typeLabel(key)}
                          {hit && hit.by !== 'victim' ? ` ${Math.round(hit.score * 100)}%` : ''}
                        </button>
                      )
                    })}
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <div className="studio-manual-add">
          <h3>{t.addManual}</h3>
          <div className="studio-meta-grid">
            <input
              aria-label={t.manualSender}
              placeholder={t.manualSender}
              value={manualSender}
              onChange={e => setManualSender(e.target.value)}
            />
            <input
              aria-label={t.manualInput}
              placeholder={t.manualInput}
              value={manualText}
              onChange={e => setManualText(e.target.value)}
            />
          </div>
          <button type="button" className="secondary" disabled={!manualText.trim()} onClick={addManualMessage}>
            {t.addBtn}
          </button>
        </div>
      </div>

      {messages.length > 0 && (
        <div className="studio-context">
          <h2>{t.contextTitle}</h2>
          <div className="studio-context-controls">
            <label htmlFor="studio-context-count">{t.contextCount}</label>
            <select
              id="studio-context-count"
              value={contextCount}
              onChange={e => { setContextCount(Number(e.target.value)); invalidateApproval() }}
            >
              <option value={3}>3</option>
              <option value={4}>4</option>
              <option value={5}>5</option>
            </select>
            <label className="check">
              <input
                type="checkbox"
                checked={hideBystanders}
                onChange={e => { setHideBystanders(e.target.checked); invalidateApproval() }}
              />
              <span>{t.hideBystanders}</span>
            </label>
          </div>
          {contextMessages.length ? (
            <ul className="capture-messages context">
              {contextMessages.map(m => (
                <li key={m.id}>
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={!excludedContext.has(m.id)}
                      onChange={e => {
                        setExcludedContext(prev => {
                          const next = new Set(prev)
                          if (e.target.checked) next.delete(m.id)
                          else next.add(m.id)
                          return next
                        })
                        invalidateApproval()
                      }}
                    />
                    <span>{m.author ? `${m.author}: ` : ''}{m.text}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p>{t.noContext}</p>
          )}
        </div>
      )}

      {hasContent && (
        <div className="studio-seal">
          <h2>{t.sealSection}</h2>
          <label className="check">
            <input
              id="studio-approve"
              type="checkbox"
              checked={approved}
              onChange={e => void handleApproveToggle(e.target.checked)}
            />
            <span>{t.approveCheck}</span>
          </label>

          {prepared && (
            <dl className="capture-facts">
              <div><dt>{t.hashLabel}</dt><dd><code data-testid="studio-hash">{prepared.sha256}</code></dd></div>
              <div><dt>{t.blurredCount}</dt><dd>{prepared.blurredCount}</dd></div>
            </dl>
          )}

          {sealError != null && <p role="alert" className="error">{problem(sealError, lang)}</p>}

          {sealed ? (
            <div role="status" className={prepared && sealed.sha256 === prepared.sha256 ? 'success-note' : 'error'}>
              <p>{sealed.duplicate ? t.sealedDup : prepared && sealed.sha256 === prepared.sha256 ? t.sealedOk : t.sealedMismatch}</p>
              <p><code>{sealed.sha256}</code></p>
            </div>
          ) : (
            approved && prepared && (
              <div className="studio-attach">
                <div className="capture-actions">
                  <button type="button" className="secondary" onClick={handleDownload}>{t.downloadPng}</button>
                  <button type="button" className="secondary" onClick={handleDiscard}>{t.discard}</button>
                </div>
                <h3>{t.attachTitle}</h3>
                <p>{t.attachHelp}</p>
                <Form lang={lang} autoComplete="off" onSubmit={e => void handleSealToCase(e)}>
                  <label htmlFor="studio-complaint-id">{t.complaintId}</label>
                  <input
                    id="studio-complaint-id"
                    name="complaint_id"
                    defaultValue={defaultCredentials?.complaint_id || ''}
                    required
                    minLength={5}
                    maxLength={32}
                    autoCapitalize="characters"
                    spellCheck={false}
                  />
                  <label htmlFor="studio-passphrase">{t.passphrase}</label>
                  <PasswordInput
                    id="studio-passphrase"
                    name="passphrase"
                    defaultValue={defaultCredentials?.passphrase || ''}
                    required
                    minLength={11}
                    maxLength={200}
                    showLabel={ui[lang].showPhrase}
                    hideLabel={ui[lang].hidePhrase}
                  />
                  <button className="primary form-submit" disabled={sealBusy}>
                    {sealBusy ? t.sealing : t.sealButton}
                  </button>
                </Form>
              </div>
            )
          )}
        </div>
      )}
    </section>
  )
}
