import { ArrowDownUp, ArrowRight, ChevronRight, Compass, List, Map, Plug, Radio, Search, X, Zap } from 'lucide-react'
import { lazy, Suspense, useRef, useState } from 'react'
import { availability, condition, useStations } from '../lib/live'
import type { Station } from '../lib/live'
import { StationMap } from '../components/station-map'
import type { Coordinate } from '../components/station-map'

type Filter = 'all' | 'available' | 'fast' | 'type2'
const filters: { value: Filter; label: string }[] = [
  { value: 'all', label: 'All stations' }, { value: 'available', label: 'Available now' },
  { value: 'fast', label: 'DC fast' }, { value: 'type2', label: 'Type 2' },
]
const noStations: Station[] = []
const StationDetail = lazy(() => import('../components/station-detail'))

function distanceTo(a: Coordinate, b: Coordinate) {
  const rad = Math.PI / 180
  const latitude = (b.lat - a.lat) * rad
  const longitude = (b.lng - a.lng) * rad
  const h = Math.sin(latitude / 2) ** 2 + Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(longitude / 2) ** 2
  return 12742 * Math.asin(Math.sqrt(Math.min(1, h)))
}

function StationCard({ station, live, coordinate, open }: { station: Station; live: boolean; coordinate: Coordinate | null; open: () => void }) {
  const free = availability(station.points)
  const state = condition(station.points)
  const power = Math.max(...station.points.map(point => point.kw), 0)
  const statusLabel = live ? free ? `${free} of ${station.points.length} available` : state === 'busy' ? 'No free plugs' : 'Unavailable' : 'Last known status'
  return <button type="button" className="station-card" onClick={open}>
    <span className={`station-icon ${live ? state : ''}`}><img src={`/brand/${live ? state : 'charger'}.png`} alt="" width="24" height="31" /></span>
    <span className="station-card-body">
      <strong>{station.name}</strong>
      <span className="station-area">{station.area}{coordinate && ` · ${distanceTo(coordinate, station).toFixed(1)} km straight-line`}</span>
      <span className="station-meta"><span className={`station-status ${live ? state : 'unknown'}`}><i />{statusLabel}</span><span>{power} kW</span></span>
    </span>
    <ChevronRight className="station-next" size={17} aria-hidden="true" />
  </button>
}

export function Discovery({ embedded = false }: { embedded?: boolean }) {
  const feed = useStations()
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [mode, setMode] = useState<'map' | 'list'>('map')
  const [coordinate, setCoordinate] = useState<Coordinate | null>(null)
  const [geoMessage, setGeoMessage] = useState('')
  const [selectedId, setSelectedId] = useState<string>()
  const [detailOpen, setDetailOpen] = useState(false)
  const trigger = useRef<HTMLElement | null>(null)
  const search = useRef<HTMLInputElement>(null)
  const all = feed.data?.stations ?? noStations
  const term = query.trim().toLocaleLowerCase()
  const stations = all.filter(station => {
    if (term && !`${station.name} ${station.area} ${station.operator} ${station.id} Ahmedabad`.toLocaleLowerCase().includes(term)) return false
    if (filter === 'available') return feed.live && availability(station.points) > 0
    if (filter === 'fast') return station.points.some(point => point.connector === 'CCS2' && point.kw >= 30)
    if (filter === 'type2') return station.points.some(point => point.connector === 'Type 2')
    return true
  })
  if (coordinate) stations.sort((a, b) => distanceTo(coordinate, a) - distanceTo(coordinate, b))
  const selected = all.find(station => station.id === selectedId)
  const Heading = embedded ? 'h2' : 'h1'

  function locate() {
    if (!navigator.geolocation) {
      setGeoMessage('Location is unavailable. Search for an Ahmedabad neighbourhood.')
      return
    }
    setGeoMessage('Finding your location…')
    navigator.geolocation.getCurrentPosition(({ coords }) => {
      setCoordinate({ lat: coords.latitude, lng: coords.longitude })
      setGeoMessage('Showing straight-line distances to the simulated stations.')
    }, () => setGeoMessage('Location could not be accessed. Search for an Ahmedabad neighbourhood.'), { timeout: 7000 })
  }

  function select(station: Station) {
    trigger.current = document.activeElement instanceof HTMLElement ? document.activeElement : null
    setDetailOpen(true)
    setSelectedId(station.id)
  }

  return <section className={`discovery ${embedded ? 'embedded' : ''}`}>
    <div className="wrap">
      <div className="discovery-heading">
        <div><Heading>Explore Ahmedabad<span>.</span></Heading><p>Search by area or select a station on the map.</p></div>
        <div className={`feed ${feed.live ? 'live' : ''}`} role="status"><Radio size={15} aria-hidden="true" />
          {feed.live ? 'Live simulation' : feed.data ? 'Last known data' : 'Connecting to simulation'}
        </div>
      </div>
      <div className={`discovery-panel view-${mode}`}>
        <div className="discovery-tools">
          <label className="search-field"><Search size={19} aria-hidden="true" /><span className="sr-only">Search stations</span>
            <input ref={search} type="search" placeholder="Search station or area" value={query} onChange={event => setQuery(event.target.value)} />
            {query && <button className="search-clear" aria-label="Clear search" onClick={() => { setQuery(''); search.current?.focus() }}><X size={17} /></button>}
          </label>
          <div className="filters" aria-label="Filter charging stations">
            {filters.map(item => <button className="filter" key={item.value} aria-pressed={filter === item.value} onClick={() => setFilter(item.value)}>
              {item.value === 'fast' && <Zap size={14} aria-hidden="true" />}{item.label}
            </button>)}
          </div>
        </div>
        <div className="map-mode" aria-label="Station view">
          <button aria-pressed={mode === 'map'} onClick={() => setMode('map')}><Map size={16} /> Map</button>
          <button aria-pressed={mode === 'list'} onClick={() => setMode('list')}><List size={17} /> List</button>
        </div>
        <div className="map-pane">
          <StationMap stations={stations} live={feed.live} selected={detailOpen ? selectedId : undefined} location={coordinate} onSelect={select} onLocate={locate} />
          <div className="map-bottom">
            <div className="map-legend" aria-label="Map legend">
              {feed.live ? <><span><i /> Available</span><span><i className="busy" /> Busy</span><span><i className="fault" /> Unavailable</span></>
                : <span><i className="unknown" /> Last known status</span>}
            </div>
            {geoMessage && <span role="status">{geoMessage}</span>}
          </div>
        </div>
        <div className="station-pane">
          <div className="station-pane-heading"><strong>{feed.data ? `${stations.length} ${stations.length === 1 ? 'station' : 'stations'}` : 'Charging stations'}</strong>
            <span>{coordinate ? <><ArrowDownUp size={13} /> By distance</> : 'Ahmedabad'}</span></div>
          <div className="station-list" aria-label="Station results">
            {feed.isPending && !feed.data ? <div className="station-loading" role="status">Loading simulated stations…</div>
              : feed.isError && !feed.data ? <div className="empty-state"><Radio size={22} /><strong>Simulation is unavailable</strong><button onClick={() => void feed.refetch()}>Try again <ArrowRight size={15} /></button></div>
              : stations.length === 0 ? <div className="empty-state"><Compass size={24} /><strong>{filter === 'available' && !feed.live ? 'Availability needs a live connection' : 'No matching stations'}</strong><button onClick={() => { setQuery(''); setFilter('all') }}>Reset filters <ArrowRight size={15} /></button></div>
              : stations.map(station => <StationCard key={station.id} station={station} live={feed.live} coordinate={coordinate} open={() => select(station)} />)}
          </div>
        </div>
      </div>
      <div className="map-note">
        <Plug size={16} aria-hidden="true" /> Station locations, charger states and tariffs in EVOLT are simulated.
      </div>
    </div>
    {selected && <Suspense fallback={<span className="sr-only" role="status">Loading station details…</span>}>
      <StationDetail station={selected} open={detailOpen} live={feed.live} close={() => setDetailOpen(false)} restoreFocus={() => trigger.current?.focus()} />
    </Suspense>}
  </section>
}
