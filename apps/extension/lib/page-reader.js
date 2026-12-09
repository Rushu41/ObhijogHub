// Injected into the current tab only after the user clicks the extension.
// It reads the text that is visible on screen right now: no scrolling, no clicking,
// no loading more comments and no reading of hidden parts of the page.
// Chrome serialises this function, so it must not use anything from outside its own body.
export function readVisiblePage() {
  const MESSAGE = '[role="article"],article,[role="listitem"],[role="row"],li,[data-testid*="message" i],[data-testid*="comment" i],[data-testid*="tweet" i],[class*="message" i],[class*="comment" i],[class*="bubble" i],[class*="chat-item" i],[class*="post" i]'
  const BLOCK = new Set(['block', 'flex', 'grid', 'list-item', 'table', 'table-cell', 'table-row', 'flow-root'])
  const SKIP = 'script,style,noscript,template,svg,[aria-hidden="true"],input,textarea,select,button,nav,header,footer,[contenteditable="true"]'
  const vw = window.innerWidth
  const vh = window.innerHeight
  const onScreen = r => r.width > 1 && r.height > 1 && r.bottom > 0 && r.right > 0 && r.top < vh && r.left < vw
  const clean = value => (value || '').replace(/\s+/g, ' ').trim()
  const clip = r => {
    const x = Math.max(0, r.left), y = Math.max(0, r.top)
    return { x, y, w: Math.min(vw, r.right) - x, h: Math.min(vh, r.bottom) - y }
  }
  const profileLike = href => {
    try {
      const url = new URL(href, location.href)
      if (!/^https?:$/.test(url.protocol)) return false
      const path = url.pathname.toLowerCase()
      if (path === '/' || path === '') return false
      return /profile\.php/.test(path) || !/\/(hashtag|photo|photos|video|videos|watch|posts|status|groups|events|search|share|sharer|l\.php|login|help|policies|settings|notifications)\b/.test(path)
    } catch { return false }
  }
  const selection = window.getSelection()
  const selectedText = clean(selection ? selection.toString() : '').slice(0, 2000)
  const selectedRange = selection && selection.rangeCount && selectedText ? selection.getRangeAt(0) : null

  // Each visible text node belongs to the nearest message, comment or post around it
  // (or, on pages without such markup, to its nearest block). Nested replies therefore
  // keep their own text and the parent comment keeps only its own words.
  const groups = new Map()
  const blockOf = new Map()
  const walker = document.createTreeWalker(document.body || document.documentElement, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      if (!clean(node.nodeValue)) return NodeFilter.FILTER_REJECT
      const parent = node.parentElement
      return !parent || parent.closest(SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT
    },
  })
  for (let node = walker.nextNode(), seen = 0; node && seen < 5000; node = walker.nextNode(), seen++) {
    const parent = node.parentElement
    if (parent.checkVisibility && !parent.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue
    const range = document.createRange()
    range.selectNodeContents(node)
    const rect = range.getBoundingClientRect()
    if (!onScreen(rect)) continue
    let block = blockOf.get(parent)
    if (!block) {
      block = parent
      while (block.parentElement && !BLOCK.has(getComputedStyle(block).display)) block = block.parentElement
      blockOf.set(parent, block)
    }
    const message = block.closest(MESSAGE)
    const container = message && message.getBoundingClientRect().height < vh * 0.8 ? message : block
    if (!groups.has(container)) groups.set(container, [])
    groups.get(container).push({ node, block, rect })
  }

  const containers = [...groups.keys()]
  const blocks = []
  for (const [el, parts] of groups) {
    let text = ''
    let previous = null
    for (const part of parts) {
      text += (previous && previous !== part.block ? ' ' : '') + part.node.nodeValue
      previous = part.block
    }
    text = clean(text).slice(0, 2000)
    if (!text) continue
    const left = Math.max(0, Math.min(...parts.map(p => p.rect.left)))
    const top = Math.max(0, Math.min(...parts.map(p => p.rect.top)))
    const right = Math.min(vw, Math.max(...parts.map(p => p.rect.right)))
    const bottom = Math.min(vh, Math.max(...parts.map(p => p.rect.bottom)))
    const nested = containers.filter(other => other !== el && el.contains(other))
    const link = [...el.querySelectorAll('a[href]')].find(a => {
      if (nested.some(n => n.contains(a))) return false
      const label = clean(a.innerText)
      return label && label.length <= 60 && onScreen(a.getBoundingClientRect()) && profileLike(a.href)
    })
    const author = link ? clean(link.innerText).slice(0, 80) : null
    // Where the sender's name and pictures (profile photo, shared photo or video) are on screen, so the
    // review screen can offer to hide other people. Only positions are kept, never the pictures themselves.
    const pictures = [...el.querySelectorAll('img,picture,video,canvas,[role="img"]')]
      .filter(p => !nested.some(n => n.contains(p)) && !(p.tagName === 'IMG' && p.closest('picture')))
      .map(p => p.getBoundingClientRect())
      .filter(r => onScreen(r) && r.width >= 16 && r.height >= 16)
      .slice(0, 10)
      .map(clip)
    // Most sites print the sender's name first; keep it as the sender, not as message text.
    const body = author && text.startsWith(author) && text.length > author.length ? clean(text.slice(author.length).replace(/^[\s:·•-]+/, '')) : text
    blocks.push({
      text: body,
      author,
      profile: link ? link.href : null,
      rect: { x: left, y: top, w: right - left, h: bottom - top },
      nameRect: link ? clip(link.getBoundingClientRect()) : null,
      pictures,
      selected: Boolean(selectedRange && parts.some(p => selectedRange.intersectsNode(p.node))),
    })
    if (blocks.length >= 150) break
  }
  blocks.sort((a, b) => (Math.abs(a.rect.y - b.rect.y) < 4 ? a.rect.x - b.rect.x : a.rect.y - b.rect.y))
  if (selectedText && !blocks.some(b => b.selected)) {
    const r = selectedRange.getBoundingClientRect()
    blocks.push({ text: selectedText, author: null, profile: null, rect: { x: r.left, y: r.top, w: r.width, h: r.height }, nameRect: null, pictures: [], selected: true })
  }
  return {
    url: location.href,
    title: clean(document.title).slice(0, 300),
    viewport: { width: vw, height: vh, dpr: window.devicePixelRatio || 1 },
    selectedText,
    blocks,
    readable: blocks.reduce((sum, b) => sum + b.text.length, 0) >= 20,
  }
}
