// React Bits GlassSurface, adapted for an inert, pill-shaped navigation background.
import { useEffect, useId, useRef, useState } from 'react'
import type { CSSProperties } from 'react'

const opacity = .93
const blur = 8
const displace = .4
const distortionScale = -130
const offsets = [0, 3, 6]
const edge = .08

function displacementMap(w: number, h: number) {
  const borderRadius = h / 2
  const svgContent = `
    <svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <linearGradient id="red" x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="#0000"/>
          <stop offset="100%" stop-color="red"/>
        </linearGradient>
        <linearGradient id="blue" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="#0000"/>
          <stop offset="100%" stop-color="blue"/>
        </linearGradient>
      </defs>
      <rect x="0" y="0" width="${w}" height="${h}" fill="black"></rect>
      <rect x="0" y="0" width="${w}" height="${h}" rx="${borderRadius}" fill="url(#red)" />
      <rect x="0" y="0" width="${w}" height="${h}" rx="${borderRadius}" fill="url(#blue)" style="mix-blend-mode: difference" />
    </svg>
  `;

  return `data:image/svg+xml,${encodeURIComponent(svgContent)}`;
}

export function GlassSurface() {
  const id = 'glass-' + useId().replace(/:/g, '-')
  const surface = useRef<HTMLDivElement>(null)
  const lens = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<{ url: string; w: number; h: number }>()
  const [kernel, setKernel] = useState<{ order: number; matrix: string }>()
  const [mirror, setMirror] = useState(false)

  useEffect(() => {
    const glass = surface.current!
    const host = lens.current!
    const webkit = /AppleWebKit/.test(navigator.userAgent) && !/Chrome|Chromium|Edg\//.test(navigator.userAgent)
    const native = !webkit && !/Firefox\//.test(navigator.userAgent) && CSS.supports('backdrop-filter', 'url(#glass)')
    const contrast = matchMedia('(prefers-contrast: more), (forced-colors: active)')
    let revision = 0
    let stop: (() => void) | undefined
    const refresh = async () => {
      const current = ++revision
      const w = glass.offsetWidth
      const h = glass.offsetHeight
      if (!w || !h || contrast.matches) {
        stop?.()
        stop = undefined
        setMap(undefined)
        return
      }

      // Rasterize before filtering so the three channels share the same decoded map.
      const fallback = () => {
        stop?.()
        stop = undefined
        setMap(undefined)
      }
      try {
        const { createMirror, lensMap, softKernel } = await import('./glass-mirror.js')
        if (current !== revision) return
        const url = await lensMap(displacementMap(w, h), w, h, {
          inset: h * edge / 2, radius: h / 2, blur, level: .5, strength: opacity,
        }, distortionScale, 0, 2)
        if (current !== revision) return
        if (native) {
          setMap({ url, w, h })
          return
        }
        // WebKit and Firefox filter a clipped, non-interactive reflection of main.
        stop ??= createMirror(glass, host, () => document.getElementById('main'), fallback)
        const sigma = displace * window.devicePixelRatio
        setKernel(webkit && sigma <= 1.7 ? softKernel(sigma) : undefined)
        setMirror(true)
        setMap({ url, w, h })
      } catch {
        if (current === revision) fallback()
      }
    }
    const observer = new ResizeObserver(refresh)
    observer.observe(glass)
    contrast.addEventListener('change', refresh)
    return () => {
      revision++
      observer.disconnect()
      contrast.removeEventListener('change', refresh)
      stop?.()
    }
  }, [])

  // Rebind the live filter after WebKit finishes decoding the displacement image.
  useEffect(() => {
    if (!mirror || !map) return
    const host = lens.current!
    const filter = surface.current!.querySelector('filter')!
    let stamp = 0
    const bind = () => {
      filter.id = id + '-' + ++stamp
      host.style.filter = 'url(#' + filter.id + ') saturate(1.45)'
    }
    bind()
    const timers = [60, 250, 700].map(delay => window.setTimeout(bind, delay))
    return () => {
      timers.forEach(timer => clearTimeout(timer))
      host.style.filter = ''
    }
  }, [id, map, mirror])

  const mode = !map ? 'fallback' : mirror ? 'mirror' : 'svg'
  return <div ref={surface} aria-hidden="true" className={'glass-surface glass-surface--' + mode}
    style={{ '--filter-id': 'url(#' + id + ')' } as CSSProperties}>
    <svg width="0" height="0" className="glass-surface__filter">
      <defs>
        <filter id={id} colorInterpolationFilters="sRGB" x="0%" y="0%" width="100%" height="100%">
          <feImage href={map?.url} x="0" y="0" width={map?.w} height={map?.h} preserveAspectRatio="none" result="map" />
          {offsets.map((offset, i) => <feDisplacementMap key={offset} in="SourceGraphic" in2="map"
            xChannelSelector="R" yChannelSelector="G" scale={distortionScale + offset} result={'d' + i} />)}
          <feColorMatrix in="d0" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0" result="red" />
          <feColorMatrix in="d1" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0" result="green" />
          <feColorMatrix in="d2" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0" result="blue" />
          <feBlend in="red" in2="green" mode="screen" result="rg" />
          <feBlend in="rg" in2="blue" mode="screen" result="output" />
          {kernel ? <feConvolveMatrix in="output" order={kernel.order} kernelMatrix={kernel.matrix} divisor="1" />
            : <feGaussianBlur in="output" stdDeviation={displace} />}
        </filter>
      </defs>
    </svg>
    <div className="glass-surface__lens" ref={lens} data-glass-lens="" />
  </div>
}
