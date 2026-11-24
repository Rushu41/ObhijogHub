import { useEffect, useRef, useState } from 'react'
import * as THREE from 'three'

/** Decorative scene only. Reporting and navigation never depend on WebGL. */
export default function HeroScene() {
  const hostRef = useRef<HTMLDivElement>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
    const scene = new THREE.Scene()
    const camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100)
    camera.position.set(0, 0.1, 8.5)
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, powerPreference: 'low-power' })
    } catch {
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.8))
    renderer.outputColorSpace = THREE.SRGBColorSpace
    renderer.toneMapping = THREE.ACESFilmicToneMapping
    renderer.toneMappingExposure = 1.45
    renderer.domElement.setAttribute('aria-hidden', 'true')
    host.appendChild(renderer.domElement)
    setReady(true)

    const assembly = new THREE.Group()
    scene.add(assembly)
    const shield = new THREE.Shape()
    shield.moveTo(0, 1.6)
    shield.bezierCurveTo(0.55, 1.3, 1.13, 1.26, 1.32, 1.12)
    shield.lineTo(1.25, -0.27)
    shield.bezierCurveTo(1.17, -1.15, 0.48, -1.52, 0, -1.82)
    shield.bezierCurveTo(-0.48, -1.52, -1.17, -1.15, -1.25, -0.27)
    shield.lineTo(-1.32, 1.12)
    shield.bezierCurveTo(-1.13, 1.26, -0.55, 1.3, 0, 1.6)
    const bodyGeometry = new THREE.ExtrudeGeometry(shield, {
      depth: 0.26, bevelEnabled: true, bevelSegments: 4, steps: 1,
      bevelSize: 0.09, bevelThickness: 0.08, curveSegments: 16,
    })
    bodyGeometry.center()
    const body = new THREE.Mesh(bodyGeometry, new THREE.MeshPhysicalMaterial({
      color: 0x168ca0, emissive: 0x063a49, emissiveIntensity: 0.42,
      metalness: 0.72, roughness: 0.16, clearcoat: 1, clearcoatRoughness: 0.08,
    }))
    body.rotation.z = -0.07
    assembly.add(body)

    const innerShape = new THREE.Shape()
    innerShape.moveTo(0, 1.02)
    innerShape.bezierCurveTo(0.33, 0.86, 0.7, 0.79, 0.83, 0.7)
    innerShape.lineTo(0.79, -0.2)
    innerShape.bezierCurveTo(0.73, -0.77, 0.28, -1.04, 0, -1.23)
    innerShape.bezierCurveTo(-0.28, -1.04, -0.73, -0.77, -0.79, -0.2)
    innerShape.lineTo(-0.83, 0.7)
    innerShape.bezierCurveTo(-0.7, 0.79, -0.33, 0.86, 0, 1.02)
    const inset = new THREE.Mesh(new THREE.ShapeGeometry(innerShape, 16), new THREE.MeshPhysicalMaterial({
      color: 0x0b1733, emissive: 0x091f3a, emissiveIntensity: 0.5,
      metalness: 0.48, roughness: 0.24, clearcoat: 1, side: THREE.DoubleSide,
    }))
    inset.position.z = 0.24
    inset.rotation.z = -0.07
    assembly.add(inset)

    const lineMaterial = new THREE.MeshStandardMaterial({
      color: 0x65f2ff, emissive: 0x1db9ca, emissiveIntensity: 1.4, metalness: 0.72, roughness: 0.15,
    })
    const check = new THREE.Group()
    const makeBar = (a: THREE.Vector3, b: THREE.Vector3) => {
      const direction = b.clone().sub(a)
      const bar = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, direction.length() - 0.18, 6, 10), lineMaterial)
      bar.position.copy(a.clone().add(b).multiplyScalar(0.5))
      bar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.normalize())
      check.add(bar)
    }
    makeBar(new THREE.Vector3(-0.47, -0.08, 0.33), new THREE.Vector3(-0.08, -0.47, 0.33))
    makeBar(new THREE.Vector3(-0.08, -0.47, 0.33), new THREE.Vector3(0.62, 0.36, 0.33))
    check.rotation.z = -0.07
    assembly.add(check)

    const rings = new THREE.Group()
    scene.add(rings)
    const ringMaterial = new THREE.MeshBasicMaterial({ color: 0x7dede2, transparent: true, opacity: 0.62 })
    const goldRingMaterial = new THREE.MeshBasicMaterial({ color: 0x2d7ff9, transparent: true, opacity: 0.76 })
    for (const [radius, tube, tilt, material] of [
      [2.15, 0.012, 0.38, ringMaterial], [2.48, 0.018, -0.52, goldRingMaterial],
      [2.83, 0.008, 0.85, ringMaterial],
    ] as const) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 8, 120), material)
      ring.rotation.set(tilt, 0.38, tilt * 0.45)
      rings.add(ring)
    }

    const latticeGeometry = new THREE.IcosahedronGeometry(2.05, 1)
    const latticeMaterial = new THREE.MeshBasicMaterial({
      color: 0x2d7ff9, wireframe: true, transparent: true, opacity: 0.12,
    })
    const lattice = new THREE.Mesh(latticeGeometry, latticeMaterial)
    lattice.scale.set(1.05, 1.05, 0.66)
    lattice.position.z = -0.65
    scene.add(lattice)

    const satellites = new THREE.Group()
    scene.add(satellites)
    const shardGeometry = new THREE.BoxGeometry(0.46, 0.31, 0.055, 2, 2, 1)
    const shardCyan = new THREE.MeshPhysicalMaterial({
      color: 0x7dede2, emissive: 0x087f75, emissiveIntensity: 0.68,
      transparent: true, opacity: 0.78, metalness: 0.25, roughness: 0.16,
    })
    const shardBlue = new THREE.MeshPhysicalMaterial({
      color: 0x4b9dff, emissive: 0x0c4d91, emissiveIntensity: 0.72,
      transparent: true, opacity: 0.8, metalness: 0.3, roughness: 0.14,
    })
    for (let i = 0; i < 9; i++) {
      const angle = (i / 9) * Math.PI * 2
      const shard = new THREE.Mesh(shardGeometry, i % 3 === 0 ? shardCyan : shardBlue)
      const baseZ = -0.05 + (i % 3) * 0.28
      shard.position.set(Math.cos(angle) * 2.62, Math.sin(angle) * 1.72, baseZ)
      shard.rotation.set(angle * 0.23, angle, angle * -0.42)
      shard.userData.phase = angle
      shard.userData.baseZ = baseZ
      satellites.add(shard)
    }
    const stars = new THREE.Group()
    scene.add(stars)
    const dotGeometry = new THREE.SphereGeometry(0.025, 8, 8)
    const dotMaterial = new THREE.MeshBasicMaterial({ color: 0x8debf5 })
    for (let i = 0; i < 34; i++) {
      const angle = i * 2.39996
      const radius = 2.9 + (i % 5) * 0.18
      const dot = new THREE.Mesh(dotGeometry, dotMaterial)
      dot.position.set(Math.cos(angle) * radius, Math.sin(angle) * radius * 0.8, -0.8 - (i % 3) * 0.15)
      stars.add(dot)
    }
    scene.add(new THREE.AmbientLight(0x7fcfc8, 1.35))
    const key = new THREE.DirectionalLight(0xb8fff9, 5.2)
    key.position.set(-3, 5, 6)
    scene.add(key)
    const ocean = new THREE.PointLight(0x2d7ff9, 82)
    ocean.position.set(3, -1, 4)
    scene.add(ocean)

    const resize = () => {
      const { width, height } = host.getBoundingClientRect()
      if (!width || !height) return
      camera.aspect = width / height
      camera.position.z = width < 380 ? 10.5 : width < 500 ? 9.5 : 8.5
      camera.updateProjectionMatrix()
      renderer.setSize(width, height, false)
      renderer.render(scene, camera)
    }
    const observer = new ResizeObserver(resize)
    observer.observe(host)
    resize()
    let pointerX = 0
    let pointerY = 0
    const pointerMove = (event: PointerEvent) => {
      const bounds = host.getBoundingClientRect()
      pointerX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 0.4
      pointerY = ((event.clientY - bounds.top) / bounds.height - 0.5) * 0.3
    }
    const pointerLeave = () => { pointerX = 0; pointerY = 0 }
    host.addEventListener('pointermove', pointerMove)
    host.addEventListener('pointerleave', pointerLeave)
    let visible = false
    let contextLost = false
    let frame = 0
    const started = performance.now()
    const animate = () => {
      frame = requestAnimationFrame(animate)
      const elapsed = (performance.now() - started) / 1000
      assembly.rotation.y += (Math.sin(elapsed * 0.55) * 0.16 + pointerX - assembly.rotation.y) * 0.035
      assembly.rotation.x += (-pointerY - assembly.rotation.x) * 0.035
      assembly.position.y = Math.sin(elapsed * 1.05) * 0.07
      rings.rotation.z = elapsed * 0.045
      rings.rotation.y = Math.sin(elapsed * 0.35) * 0.08
      lattice.rotation.y = -elapsed * 0.035
      lattice.rotation.z = elapsed * 0.018
      satellites.rotation.z = -elapsed * 0.075
      satellites.children.forEach(child => {
        child.rotation.x += 0.0025
        child.rotation.y += 0.004
        child.position.z = child.userData.baseZ + Math.sin(elapsed * 1.25 + child.userData.phase) * 0.12
      })
      renderer.render(scene, camera)
    }
    const motionChange = () => {
      cancelAnimationFrame(frame)
      if (visible && !contextLost && !document.hidden && !reducedMotion.matches) animate()
    }
    const visibility = new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; motionChange() })
    visibility.observe(host)
    const lost = () => { contextLost = true; setReady(false); motionChange() }
    const restored = () => { contextLost = false; setReady(true); resize(); motionChange() }
    renderer.domElement.addEventListener('webglcontextlost', lost)
    renderer.domElement.addEventListener('webglcontextrestored', restored)
    document.addEventListener('visibilitychange', motionChange)
    reducedMotion.addEventListener('change', motionChange)
    return () => {
      cancelAnimationFrame(frame)
      observer.disconnect()
      visibility.disconnect()
      host.removeEventListener('pointermove', pointerMove)
      host.removeEventListener('pointerleave', pointerLeave)
      reducedMotion.removeEventListener('change', motionChange)
      bodyGeometry.dispose()
      body.material.dispose()
      inset.geometry.dispose()
      inset.material.dispose()
      lineMaterial.dispose()
      check.children.forEach(child => (child as THREE.Mesh).geometry.dispose())
      rings.children.forEach(child => (child as THREE.Mesh).geometry.dispose())
      ringMaterial.dispose()
      goldRingMaterial.dispose()
      latticeGeometry.dispose()
      latticeMaterial.dispose()
      shardGeometry.dispose()
      shardCyan.dispose()
      shardBlue.dispose()
      dotGeometry.dispose()
      dotMaterial.dispose()
      renderer.domElement.removeEventListener('webglcontextlost', lost)
      renderer.domElement.removeEventListener('webglcontextrestored', restored)
      document.removeEventListener('visibilitychange', motionChange)
      renderer.dispose()
      renderer.domElement.remove()
    }
  }, [])

  return <div ref={hostRef} className={`hero-scene${ready ? ' is-ready' : ''}`} aria-hidden="true">
    <div className="scene-fallback"><div className="scene-fallback-shield"><span>✓</span></div></div>
  </div>
}
