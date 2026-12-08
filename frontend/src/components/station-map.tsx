import { Crosshair, LocateFixed, Minus, Plus, Zap } from 'lucide-react'
import { memo, useCallback, useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import { availability, condition } from '../lib/live'
import type { Station } from '../lib/live'

export type Coordinate = { lat: number; lng: number }
type Position = { x: number; y: number }
const ahmedabad = { lat: 23.051, lng: 72.555 }
const tileUrl = import.meta.env.VITE_TILE_URL ?? 'https://tile.openstreetmap.org/{z}/{x}/{y}.png'
const tileCredit = import.meta.env.VITE_TILE_ATTRIBUTION ?? '© OpenStreetMap contributors'

function project({ lat, lng }: Coordinate, zoom: number): Position {
  const size = 256 * 2 ** zoom
  const sin = Math.sin(Math.max(-85, Math.min(85, lat)) * Math.PI / 180)
  return { x: (lng + 180) / 360 * size, y: (.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * size }
}

function unproject({ x, y }: Position, zoom: number): Coordinate {
  const size = 256 * 2 ** zoom
  return { lat: Math.atan(Math.sinh(Math.PI * (1 - 2 * y / size))) * 180 / Math.PI, lng: x / size * 360 - 180 }
}

const Schematic = memo(function Schematic({ position, size }: { position: (c: Coordinate) => Position; size: Position }) {
  const ref = useRef<HTMLCanvasElement>(null)
  useEffect(() => {
    const canvas = ref.current
    const ctx = canvas?.getContext('2d')
    if (!canvas || !ctx || !size.x || !size.y) return
    const density = Math.min(devicePixelRatio, 2)
    canvas.width = size.x * density
    canvas.height = size.y * density
    ctx.scale(density, density)
    ctx.fillStyle = '#e8ebdf'
    ctx.fillRect(0, 0, size.x, size.y)

    function line(coords: [number, number][], color: string, width: number) {
      if (!ctx) return
      ctx.beginPath()
      coords.forEach(([lat, lng], index) => {
        const { x, y } = position({ lat, lng })
        if (index) ctx.lineTo(x, y)
        else ctx.moveTo(x, y)
      })
      ctx.strokeStyle = color
      ctx.lineWidth = width
      ctx.lineJoin = 'round'
      ctx.stroke()
    }

    for (let row = 0; row < 21; row += 1) {
      const lat = 22.942 + row * .011
      line([[lat + .014, 72.41], [lat, 72.47], [lat + .006, 72.52], [lat - .006, 72.573], [lat + .005, 72.64], [lat, 72.71]], '#fafaf5', row % 4 ? 2 : 4)
    }
    for (let column = 0; column < 24; column += 1) {
      const lng = 72.42 + column * .013
      line([[22.94, lng - .018], [22.981, lng], [23.05, lng + .008], [23.09, lng], [23.16, lng + .015]], '#fafaf5', column % 4 ? 2 : 3)
    }
    line([[22.94, 72.54], [22.98, 72.559], [23.006, 72.565], [23.025, 72.578], [23.05, 72.581], [23.077, 72.584], [23.1, 72.607], [23.17, 72.65]], '#a9cbd0', 13)
    line([[22.95, 72.5], [23.027, 72.507], [23.061, 72.5], [23.09, 72.505], [23.155, 72.52]], '#d8b871', 3)
    line([[23.035, 72.42], [23.04, 72.505], [23.052, 72.552], [23.054, 72.618], [23.045, 72.71]], '#d8b871', 3)
    ctx.font = '600 11px system-ui'
    ctx.fillStyle = '#56634f'
    ctx.textAlign = 'center'
    const names = [
      { label: 'THALTEJ', lat: 23.063, lng: 72.52 }, { label: 'AHMEDABAD', lat: 23.027, lng: 72.603 },
      { label: 'BOPAL', lat: 23.009, lng: 72.471 }, { label: 'RANIP', lat: 23.095, lng: 72.554 },
      { label: 'SATELLITE', lat: 23.009, lng: 72.535 }, { label: 'SABARMATI', lat: 23.086, lng: 72.613 },
      { label: 'MANINAGAR', lat: 22.98, lng: 72.604 }, { label: 'PALDI', lat: 22.995, lng: 72.548 },
    ]
    for (const item of names) {
      const { x, y } = position(item)
      ctx.fillText(item.label, x, y)
    }
  }, [position, size])
  return <canvas className="map-drawing" ref={ref} aria-hidden="true" />
})

type MapProps = {
  stations: Station[]; live: boolean; selected?: string; location: Coordinate | null
  onSelect: (station: Station) => void; onLocate: () => void
}

export function StationMap({ stations, live, selected, location, onSelect, onLocate }: MapProps) {
  const container = useRef<HTMLDivElement>(null)
  const drag = useRef<(Position & { center: Position; moved: boolean; id: number }) | null>(null)
  const [size, setSize] = useState<Position>({ x: 0, y: 0 })
  const [center, setCenter] = useState<Coordinate | null>(null)
  const [zoom, setZoom] = useState<number | null>(null)
  const [hasTiles, setHasTiles] = useState(false)
  const level = zoom ?? (size.x > 530 ? 12 : 11)
  const origin = project(center ?? ahmedabad, level)
  const left = origin.x - size.x / 2
  const top = origin.y - size.y / 2
  const toPosition = useCallback((coordinate: Coordinate) => {
    const point = project(coordinate, level)
    return { x: point.x - left, y: point.y - top }
  }, [left, top, level])

  useEffect(() => {
    const node = container.current
    if (!node) return
    const observer = new ResizeObserver(([entry]) => setSize({ x: entry.contentRect.width, y: entry.contentRect.height }))
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const tiles: { x: number; y: number; href: string }[] = []
  if (tileUrl && size.x && size.y) {
    for (let y = Math.floor(top / 256); y < (top + size.y) / 256; y += 1) {
      if (y < 0 || y >= 2 ** level) continue
      for (let x = Math.floor(left / 256); x < (left + size.x) / 256; x += 1) {
        const wrapped = (x + 2 ** level) % 2 ** level
        tiles.push({ x, y, href: tileUrl.replace('{z}', String(level)).replace('{x}', String(wrapped)).replace('{y}', String(y)) })
      }
    }
  }

  const clusters = new Map<string, { position: Position; stations: Station[] }>()
  const cellSize = level < 13 ? 34 : 1
  for (const station of stations) {
    const p = toPosition(station)
    if (p.x < 16 || p.y < 16 || p.x > size.x - 16 || p.y > size.y - 16) continue
    const key = `${Math.floor((p.x + left) / cellSize)}:${Math.floor((p.y + top) / cellSize)}`
    const existing = clusters.get(key)
    if (existing) existing.stations.push(station)
    else clusters.set(key, { position: p, stations: [station] })
  }

  function panStart(event: PointerEvent<HTMLDivElement>) {
    if (!event.isPrimary || event.button !== 0 || (event.target as HTMLElement).closest('button, a')) return
    event.currentTarget.setPointerCapture(event.pointerId)
    drag.current = { x: event.clientX, y: event.clientY, center: origin, moved: false, id: event.pointerId }
  }

  function panMove(event: PointerEvent<HTMLDivElement>) {
    const start = drag.current
    if (!start || event.pointerId !== start.id) return
    if (!start.moved && Math.hypot(event.clientX - start.x, event.clientY - start.y) < 9) return
    start.moved = true
    setCenter(unproject({ x: start.center.x - event.clientX + start.x, y: start.center.y - event.clientY + start.y }, level))
  }

  function move(dx: number, dy: number) {
    setCenter(unproject({ x: origin.x + dx, y: origin.y + dy }, level))
  }

  return <div className="map" ref={container} role="region" aria-label="Map of simulated charging stations"
    onPointerDown={panStart} onPointerMove={panMove} onPointerUp={() => { drag.current = null }} onPointerCancel={() => { drag.current = null }}
    tabIndex={0} onKeyDown={(event) => {
      if (event.target !== event.currentTarget) return
      const offsets: Record<string, [number, number]> = { ArrowDown: [0, 65], ArrowUp: [0, -65], ArrowLeft: [-65, 0], ArrowRight: [65, 0] }
      if (offsets[event.key]) { event.preventDefault(); move(...offsets[event.key]) }
    }}>
    <Schematic position={toPosition} size={size} />
    {tiles.map(tile => <img key={`${level}/${tile.x}/${tile.y}`} className="map-tile" alt="" draggable={false}
      src={tile.href} onLoad={(event) => { event.currentTarget.style.visibility = 'visible'; setHasTiles(true) }}
      style={{ left: tile.x * 256 - left, top: tile.y * 256 - top }} />)}
    <div className="map-caption"><MapPinIcon /> Ahmedabad, Gujarat</div>
    {location && (() => {
      const p = toPosition(location)
      return <span className="your-marker" style={{ left: p.x, top: p.y }} aria-label="Your location" />
    })()}
    {Array.from(clusters, ([key, cluster]) => {
      const [station] = cluster.stations
      const grouped = cluster.stations.length > 1
      const description = live ? `${availability(station.points)} plugs available` : 'last known status'
      return <button key={key} type="button" className={`map-pin ${!live ? 'unknown' : condition(grouped ? cluster.stations.flatMap(item => item.points) : station.points)}${station.id === selected ? ' selected' : ''}`}
        aria-label={grouped ? `Zoom into ${cluster.stations.length} stations` : `Show ${station.name}, ${description}`}
        style={{ left: cluster.position.x, top: cluster.position.y }} onClick={() => {
          if (grouped) { setCenter(station); setZoom(Math.min(17, level + 1)) }
          else onSelect(station)
        }}>
        {grouped ? cluster.stations.length : <Zap size={15} aria-hidden="true" />}
      </button>
    })}
    <div className="map-controls">
      <button title="Use my location" aria-label="Use my location" onClick={onLocate}><LocateFixed size={18} /></button>
      <button title="Reset city view" aria-label="Reset city view" onClick={() => { setCenter(null); setZoom(null) }}><Crosshair size={18} /></button>
      <button title="Zoom in" aria-label="Zoom in" onClick={() => setZoom(Math.min(17, level + 1))} disabled={level >= 17}><Plus size={19} /></button>
      <button title="Zoom out" aria-label="Zoom out" onClick={() => setZoom(Math.max(10, level - 1))} disabled={level <= 10}><Minus size={19} /></button>
    </div>
    <div className="map-credit">{hasTiles ? <a href={import.meta.env.VITE_TILE_CREDIT_URL ?? 'https://www.openstreetmap.org/copyright'}>{tileCredit}</a> : 'Schematic map · simulated locations'}</div>
  </div>
}

function MapPinIcon() { return <span className="minidot" aria-hidden="true" /> }
