import { ChevronDown, LockKeyhole, LogOut } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { sessionKey } from '../auth/client'
import { ApiError, api, labels, operatorSchema } from '../lib/live'
import type { PointStatus } from '../lib/live'

const key = ['operator', 'stations'] as const
const jsonHeaders = { 'Content-Type': 'application/json' }

export function Operator() {
  const client = useQueryClient()
  const [password, setPassword] = useState('')
  const [message, setMessage] = useState('')
  const [changes, setChanges] = useState<Record<string, PointStatus>>({})
  const operator = useQuery({ queryKey: key, queryFn: async () => operatorSchema.parse(await api('/operator/stations')), retry: false, refetchInterval: 4000 })
  const unauthorized = operator.error instanceof ApiError && operator.error.status === 401
  const forbidden = operator.error instanceof ApiError && operator.error.status === 403

  const login = useMutation({
    mutationFn: (input: string) => api('/auth/operator', { method: 'POST', headers: jsonHeaders, body: JSON.stringify({ password: input }) }),
    onSuccess: async () => {
      setPassword('')
      await Promise.all([client.invalidateQueries({ queryKey: key }), client.invalidateQueries({ queryKey: sessionKey })])
    },
  })
  const logout = useMutation({
    mutationFn: () => api('/auth/operator', { method: 'DELETE' }),
    onSuccess: async () => {
      setChanges({})
      setMessage('')
      client.setQueryData(sessionKey, null)
      await client.resetQueries({ queryKey: key })
    },
    onError: (error) => setMessage(error.message),
  })
  const update = useMutation({
    mutationFn: ({ id, status }: { id: string; status: PointStatus }) => api(`/operator/points/${encodeURIComponent(id)}`, {
      method: 'PATCH', headers: jsonHeaders, body: JSON.stringify({ status }),
    }),
    onSuccess: (_, { id, status }) => { setMessage(`${id} updated to ${labels[status].toLowerCase()}.`) },
    onError: (error) => setMessage(error.message),
    onSettled: async (_, __, { id }) => {
      setChanges(previous => { const remaining = { ...previous }; delete remaining[id]; return remaining })
      await client.invalidateQueries({ queryKey: key })
    },
  })

  function submit(event: FormEvent) { event.preventDefault(); login.mutate(password) }

  return <section className="operator-page"><div className="wrap">
    <div className="discovery-heading"><div><h1>Operator console<span>.</span></h1><p>Manage charger states for your simulated stations.</p></div>
      {operator.data && !unauthorized && <button className="button tertiary" onClick={() => logout.mutate()} disabled={logout.isPending}><LogOut size={17} /> Sign out</button>}
    </div>
    {operator.isPending ? <p role="status">Checking operator access…</p> : unauthorized ?
      <form className="operator-login" onSubmit={submit}>
        <div className="point-icon"><LockKeyhole size={22} /></div>
        <h2>Operator sign-in</h2>
        <label>Operator password<input autoComplete="current-password" type="password" value={password} onChange={event => setPassword(event.target.value)} minLength={12} maxLength={128} required /></label>
        {login.error && <p role="alert" className="inline-notice">{login.error.message}</p>}
        <button className="button primary" disabled={login.isPending}>{login.isPending ? 'Signing in…' : 'Sign in'}</button>
        <Link to="/signin">Sign in with an operator email</Link>
      </form> : forbidden ? <div className="empty-state"><strong>Operator access required</strong><Link to="/signin">Switch accounts</Link></div> : operator.isError ? <div className="empty-state"><strong>Operator console is unavailable</strong><button onClick={() => void operator.refetch()}>Try again</button></div> : operator.data && <>
      <p className="operator-feedback" role="status">{message || `Signed in to ${operator.data.operator}`}</p>
      <div className="operator-grid">{operator.data.stations.map(station => <section className="operator-station" key={station.id}>
        <h2>{station.name}</h2><p>{station.area} · {station.id}</p>
        {station.points.map(point => {
          const transitions = operator.data?.transitions[point.status] ?? []
          const change = changes[point.id]
          const chosen = change && transitions.includes(change) ? change : point.status
          return <div className="operator-point" key={point.id}>
            <label htmlFor={point.id}><strong>{point.id}</strong><small>{point.connector} · {point.kw} kW · {labels[point.status]}</small></label>
            <div className="operator-actions"><div className="select-field">
              <select aria-label={`Status for ${point.id}`} id={point.id} value={chosen} onChange={event => setChanges(previous => ({ ...previous, [point.id]: event.target.value as PointStatus }))}>
                <option value={point.status}>{labels[point.status]}</option>
                {transitions.map(value => <option key={value} value={value}>{labels[value]}</option>)}
              </select><ChevronDown size={15} />
            </div><button className="button tertiary" disabled={update.isPending || chosen === point.status} onClick={() => update.mutate({ id: point.id, status: chosen })}>Apply</button></div>
          </div>
        })}
      </section>)}</div>
    </>}
  </div></section>
}
