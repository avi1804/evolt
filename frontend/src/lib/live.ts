import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { z } from 'zod'

export const status = z.enum(['available', 'reserved', 'charging', 'maintenance', 'faulted', 'offline'])
export const labels: Record<z.infer<typeof status>, string> = {
  available: 'Available', reserved: 'Reserved', charging: 'Charging',
  maintenance: 'Maintenance', faulted: 'Faulted', offline: 'Offline',
}
export const pointSchema = z.object({
  id: z.string(), connector: z.string(), kw: z.number().positive(),
  status, updated_at: z.iso.datetime({ offset: true }),
})
const stationSchema = z.object({
  id: z.string(), name: z.string(), area: z.string(), operator: z.string(),
  lat: z.number(), lng: z.number(), rate: z.number(), site_kw: z.number(), points: z.array(pointSchema),
})
const snapshot = z.object({
  sequence: z.number().nonnegative(), server_time: z.iso.datetime({ offset: true }),
  simulated: z.literal(true), stations: z.array(stationSchema),
})
export const operatorSchema = z.object({
  operator: z.string(), stations: z.array(stationSchema), transitions: z.record(status, z.array(status)),
})

export type Station = z.infer<typeof stationSchema>
export type Point = z.infer<typeof pointSchema>
export type PointStatus = z.infer<typeof status>
type Feed = z.infer<typeof snapshot>
const stationsKey = ['stations'] as const

export class ApiError extends Error {
  constructor(public status: number, message: string) { super(message) }
}

export async function api(path: string, options?: RequestInit): Promise<unknown> {
  const response = await fetch(`/api/v1${path}`, options)
  if (response.status === 204) return undefined
  const payload = response.headers.get('content-type')?.includes('application/json') ? await response.json() : null
  if (!response.ok) throw new ApiError(response.status, typeof payload?.detail === 'string' ? payload.detail : 'Request failed. Try again.')
  return payload
}

export function useStations() {
  const client = useQueryClient()
  const query = useQuery({
    queryKey: stationsKey,
    queryFn: async () => snapshot.parse(await api('/stations')),
    staleTime: Infinity,
    retry: 1,
    structuralSharing: (old, data) => {
      const previous = old as Feed | undefined
      const next = data as Feed
      return previous && Date.parse(previous.server_time) > Date.parse(next.server_time) ? previous : next
    },
  })
  const [receivedAt, setReceivedAt] = useState(0)
  const [clock, setClock] = useState(Date.now)
  const [connected, setConnected] = useState(false)

  useEffect(() => {
    let socket: WebSocket | undefined
    let retry: number | undefined
    let delay = 1000
    let lastMessage = 0
    let stopped = false

    function connect() {
      if (stopped) return
      const url = new URL('/api/v1/stream', location.href)
      url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:'
      socket = new WebSocket(url)
      lastMessage = Date.now()
      let sequence = -1
      socket.onmessage = (event) => {
        let feed: Feed
        try { feed = snapshot.parse(JSON.parse(event.data)) } catch { return }
        if (feed.sequence < sequence) return
        sequence = feed.sequence
        lastMessage = Date.now()
        setReceivedAt(lastMessage)
        setConnected(true)
        delay = 1000
        client.setQueryData<Feed>(stationsKey, feed)
      }
      socket.onclose = () => {
        if (stopped) return
        setConnected(false)
        retry = window.setTimeout(connect, delay)
        delay = Math.min(delay * 2, 15_000)
      }
    }

    connect()
    const monitor = window.setInterval(() => {
      const time = Date.now()
      setClock(time)
      if (socket?.readyState === WebSocket.OPEN && time - lastMessage > 12_000) socket.close()
    }, 1000)
    return () => {
      stopped = true
      clearInterval(monitor)
      clearTimeout(retry)
      socket?.close()
    }
  }, [client])

  return { ...query, live: connected && clock - receivedAt < 12_000 }
}

export function availability(points: Point[]) {
  return points.filter(point => point.status === 'available').length
}

export function condition(points: Point[]) {
  if (availability(points)) return 'available'
  if (points.some(point => point.status === 'charging' || point.status === 'reserved')) return 'busy'
  return 'fault'
}
