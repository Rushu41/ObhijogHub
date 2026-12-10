// Chrome runs a serialized copy of this function in the incident tab's isolated world.
export function selectRegion(instructions, cancelLabel) {
  return new Promise(resolve => {
    const width = window.innerWidth
    const height = window.innerHeight
    const overlay = document.createElement('dialog')
    overlay.setAttribute('aria-label', instructions)
    overlay.style.cssText = 'all:initial;box-sizing:border-box;position:fixed;inset:0;width:100%;height:100%;'
      + 'max-width:none;max-height:none;margin:0;border:0;overflow:hidden;background:#0004;'
      + 'cursor:crosshair;touch-action:none;user-select:none;'
    const host = document.createElement('div')
    overlay.append(host)
    const shadow = host.attachShadow({ mode: 'closed' })
    const bar = document.createElement('div')
    bar.style.cssText = 'position:absolute;top:12px;left:50%;transform:translateX(-50%);max-width:95%;'
      + 'display:flex;align-items:center;gap:12px;padding:6px 10px;border-radius:8px;background:#12343a;'
      + 'color:white;font:14px/1.5 system-ui;cursor:default;z-index:1;pointer-events:none;'
    const label = document.createElement('span')
    label.textContent = instructions
    const cancel = document.createElement('button')
    cancel.type = 'button'
    cancel.textContent = cancelLabel
    cancel.style.cssText = 'background:white;color:#12343a;border:0;border-radius:6px;min-height:44px;'
      + 'padding:0 12px;font:inherit;cursor:pointer;pointer-events:auto;'
    bar.append(label, cancel)
    const box = document.createElement('div')
    box.style.cssText = 'display:none;position:absolute;outline:2px solid white;box-shadow:0 0 0 100vmax #0006;'
      + 'pointer-events:none;'
    const cursor = document.createElement('div')
    cursor.style.cssText = 'display:none;position:absolute;width:9px;height:9px;border:2px solid #fff;'
      + 'background:#075a5f;transform:translate(-50%,-50%);pointer-events:none;'
    shadow.append(box, cursor, bar)
    let drag = null
    let corner = null
    let point = { x: Math.round(width / 2), y: Math.round(height / 2) }
    let finished = false

    function stop() { finish(null) }
    function onVisibility() { if (document.hidden) stop() }
    const timeout = window.setTimeout(stop, 60_000)
    function finish(region) {
      if (finished) return
      finished = true
      window.clearTimeout(timeout)
      window.removeEventListener('resize', stop)
      window.removeEventListener('scroll', stop, true)
      window.removeEventListener('pagehide', stop)
      document.removeEventListener('visibilitychange', onVisibility)
      overlay.remove()
      if (!region) { resolve(null); return }
      // Let Chrome repaint the incident page before capturing it.
      const paintTimeout = window.setTimeout(() => resolve(null), 1000)
      window.requestAnimationFrame(() => window.requestAnimationFrame(() => {
        window.clearTimeout(paintTimeout)
        resolve(document.hidden || window.innerWidth !== width || window.innerHeight !== height ? null : region)
      }))
    }

    function bounded(x, y) {
      return { x: Math.max(0, Math.min(width, x)), y: Math.max(0, Math.min(height, y)) }
    }
    function bounds(from, to) {
      return { left: Math.min(from.x, to.x), top: Math.min(from.y, to.y),
        right: Math.max(from.x, to.x), bottom: Math.max(from.y, to.y) }
    }
    function draw(from, to) {
      const { left, top, right, bottom } = bounds(from, to)
      Object.assign(box.style, { display: 'block', left: left + 'px', top: top + 'px',
        width: (right - left) + 'px', height: (bottom - top) + 'px' })
    }
    function moveMarker(to) {
      point = to
      Object.assign(cursor.style, { display: 'block', left: point.x + 'px', top: point.y + 'px' })
      if (corner) draw(corner, point)
    }
    function choose(from, to) {
      const { left, top, right, bottom } = bounds(from, to)
      if (right - left < 3 || bottom - top < 3) return false
      finish({ left: left / width, top: top / height, right: right / width, bottom: bottom / height })
      return true
    }

    cancel.addEventListener('click', stop)
    bar.addEventListener('pointerdown', event => event.stopPropagation())
    overlay.addEventListener('cancel', event => { event.preventDefault(); stop() })
    overlay.addEventListener('wheel', event => event.preventDefault(), { passive: false })
    overlay.addEventListener('pointerdown', event => {
      if (!event.isTrusted || !event.isPrimary || event.button !== 0 || event.target !== overlay) return
      drag = { ...bounded(event.clientX, event.clientY), id: event.pointerId }
      overlay.setPointerCapture(event.pointerId)
    })
    overlay.addEventListener('pointermove', event => {
      if (!event.isTrusted || drag?.id !== event.pointerId) return
      draw(drag, bounded(event.clientX, event.clientY))
    })
    overlay.addEventListener('pointerup', event => {
      if (!event.isTrusted || drag?.id !== event.pointerId) return
      const from = drag
      const to = bounded(event.clientX, event.clientY)
      drag = null
      if (choose(from, to)) return
      box.style.display = 'none'
      if (Math.abs(from.x - to.x) >= 3 || Math.abs(from.y - to.y) >= 3) return
      if (corner && choose(corner, to)) return
      corner = to
      moveMarker(to)
    })
    overlay.addEventListener('pointercancel', stop)
    overlay.addEventListener('keydown', event => {
      if (!event.isTrusted) return
      const direction = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
      if (direction) {
        event.preventDefault()
        const step = event.shiftKey ? 24 : 6
        moveMarker(bounded(point.x + step * direction[0], point.y + step * direction[1]))
      } else if (event.key === 'Enter' && cursor.style.display !== 'none') {
        event.preventDefault()
        if (corner) choose(corner, point)
        else corner = point
      }
    })
    window.addEventListener('resize', stop)
    window.addEventListener('scroll', stop, true)
    window.addEventListener('pagehide', stop)
    document.addEventListener('visibilitychange', onVisibility)
    document.documentElement.append(overlay)
    overlay.showModal()
  })
}
