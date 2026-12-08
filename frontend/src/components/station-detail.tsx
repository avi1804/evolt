import { Plug, X } from 'lucide-react'
import { MotionConfig, motion } from 'motion/react'
import { Drawer } from 'vaul'
import { availability, condition, labels } from '../lib/live'
import type { Station } from '../lib/live'

const timeFormat = new Intl.DateTimeFormat('en-IN', { timeStyle: 'short', timeZone: 'Asia/Kolkata' })

export default function StationDetail({ station, open, live, close, restoreFocus }: { station: Station; open: boolean; live: boolean; close: () => void; restoreFocus: () => void }) {
  const state = condition(station.points)
  return <Drawer.Root open={open} onOpenChange={(next) => { if (!next) close() }} handleOnly disablePreventScroll={false}>
    <Drawer.Portal>
      <Drawer.Overlay className="sheet-overlay" />
      <Drawer.Content className="sheet" onCloseAutoFocus={(event) => { event.preventDefault(); restoreFocus() }}>
        <Drawer.Handle className="sheet-handle" />
        <div className="sheet-scroll">
          <div className="sheet-top">
            <span className={`station-icon ${live ? state : ''}`}><img alt="" width="31" height="44" src={`/brand/${live ? state : 'charger'}.png`} /></span>
            <Drawer.Close className="icon-button" aria-label="Close station details"><X size={19} /></Drawer.Close>
          </div>
          <Drawer.Title>{station.name}</Drawer.Title>
          <Drawer.Description>{station.area} · {station.operator} · Simulated station</Drawer.Description>
          <MotionConfig reducedMotion="user"><motion.dl className="station-facts" initial={{ opacity: .82 }} animate={{ opacity: 1 }} transition={{ duration: .16 }}>
            <div><dt>{live ? 'Available plugs' : 'Last known free'}</dt><dd>{availability(station.points)} / {station.points.length}</dd></div>
            <div><dt>Site power limit</dt><dd>{station.site_kw} kW</dd></div>
            <div><dt>Demo tariff</dt><dd>₹{station.rate}/kWh</dd></div>
          </motion.dl></MotionConfig>
          {!live && <p className="inline-notice">The status feed is disconnected. Availability may have changed.</p>}
          <h3>Charging points</h3>
          <ul className="point-list">
            {station.points.map(point => <li key={point.id}>
              <span className="point-icon"><Plug size={17} /></span>
              <span><strong>{point.connector} · {point.kw} kW</strong><small>{point.id} · status changed {timeFormat.format(new Date(point.updated_at))} IST</small></span>
              <span className={`point-status ${point.status}`}>{labels[point.status]}</span>
            </li>)}
          </ul>
        </div>
      </Drawer.Content>
    </Drawer.Portal>
  </Drawer.Root>
}
