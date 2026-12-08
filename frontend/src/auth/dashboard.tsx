import { zodResolver } from '@hookform/resolvers/zod'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowUpRight, Car, LogOut } from 'lucide-react'
import { useId, useState } from 'react'
import type { ReactNode } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '../components/ui/button'
import { api } from '../lib/live'
import { accountSchema, connector, dashboard, errorText, sendAccountRequest, sessionKey, useAccount } from './client'
import type { Account } from './client'
import { AuthError, AuthSubmit, Field } from './components'

function Protected({ role, children }: { role: 'driver' | 'admin'; children: (account: Account) => ReactNode }) {
  const account = useAccount()
  if (account.isPending) return <section className="wrap account-dashboard"><p role="status">Checking your session…</p></section>
  if (account.isError) return <section className="wrap account-dashboard">
    <AuthError message="We couldn’t check your session." />
    <Button type="button" variant="secondary" onClick={() => void account.refetch()}>Try Again</Button>
  </section>
  if (!account.data) return <Navigate to="/signin" replace />
  if (account.data.role !== role) return <Navigate to={dashboard(account.data.role)} replace />
  return <>{children(account.data)}</>
}

function DashboardHeading({ title, description }: { title: string; description: string }) {
  const client = useQueryClient()
  const navigate = useNavigate()
  const signOut = useMutation({
    mutationFn: () => sendAccountRequest('/logout'),
    onSuccess: async () => {
      await client.cancelQueries({ queryKey: sessionKey })
      client.setQueryData(sessionKey, null)
      client.removeQueries({ queryKey: ['operator', 'stations'] })
      client.removeQueries({ queryKey: ['auth', 'admin'] })
      void navigate('/signin', { replace: true })
    },
  })
  return <>
    <div className="discovery-heading">
      <div><h1>{title}</h1><p>{description}</p></div>
      <Button type="button" variant="secondary" disabled={signOut.isPending} onClick={() => signOut.mutate()}>
        <LogOut size={16} aria-hidden="true" /> {signOut.isPending ? 'Signing out…' : 'Sign Out'}
      </Button>
    </div>
    <AuthError message={signOut.error ? errorText(signOut.error) : undefined} />
  </>
}

const vehicleForm = z.object({
  model: z.string().trim().min(1, 'Enter your vehicle model.').max(80),
  connector: z.union([connector, z.literal('')]),
})

function VehicleProfile({ account }: { account: Account }) {
  const client = useQueryClient()
  const [saved, setSaved] = useState(false)
  const selectId = useId()
  const form = useForm<z.infer<typeof vehicleForm>>({
    resolver: zodResolver(vehicleForm),
    defaultValues: { model: account.vehicle_model ?? '', connector: account.vehicle_connector ?? '' },
  })
  const { errors, isSubmitting } = form.formState
  const submit = form.handleSubmit(async values => {
    setSaved(false)
    form.clearErrors('root')
    try {
      const updated = accountSchema.parse(await sendAccountRequest('/vehicle', {
        model: values.model, connector: values.connector || null,
      }, 'PUT'))
      await client.cancelQueries({ queryKey: sessionKey })
      client.setQueryData(sessionKey, updated)
      setSaved(true)
    } catch (error) {
      form.setError('root', { message: errorText(error) })
      void client.invalidateQueries({ queryKey: sessionKey })
    }
  })
  return <section className="account-card">
    <div className="auth-result-icon"><Car size={23} aria-hidden="true" /></div>
    <h2>{account.vehicle_model ? 'Your EV details' : 'Add your EV'}</h2>
    <p className="account-card-description">Save your vehicle model and plug type to refer to when looking for chargers. You can skip this step.</p>
    <form className="auth-form" onSubmit={submit} noValidate>
      <Field label="Vehicle model" field={form.register('model')} error={errors.model?.message} maxLength={80} />
      <div className="auth-field">
        <label htmlFor={selectId}>Connector type <span className="auth-optional">(optional)</span></label>
        <select id={selectId} {...form.register('connector')}>
          <option value="">Select a connector</option>
          {connector.options.map(value => <option key={value}>{value}</option>)}
        </select>
      </div>
      {saved && <p className="auth-success" role="status">EV details saved.</p>}
      <AuthError message={errors.root?.message} />
      <AuthSubmit label="Save EV Details" busyLabel="Saving EV details…" busy={isSubmitting} />
      {!account.vehicle_model && <Link className="auth-inline" to="/explore">Skip for now</Link>}
    </form>
  </section>
}

export function DriverDashboard() {
  return <Protected role="driver">{account => <section className="wrap account-dashboard">
    <DashboardHeading title={'Welcome, ' + account.full_name.split(/\s+/)[0] + '.'} description={account.email ?? 'EV Driver account'} />
    <div className="account-grid">
      <VehicleProfile key={account.id} account={account} />
      <section className="account-card">
        <h2>Find your next charge</h2>
        <p className="account-card-description">Explore simulated charger availability around Ahmedabad.</p>
        <Button asChild><Link to="/explore">Explore Chargers <ArrowUpRight size={16} aria-hidden="true" /></Link></Button>
      </section>
    </div>
  </section>}</Protected>
}

const summarySchema = z.object({ total_accounts: z.number(), verified_accounts: z.number() })

function AdminSummary() {
  const summary = useQuery({
    queryKey: ['auth', 'admin'],
    queryFn: async () => summarySchema.parse(await api('/auth/admin/summary')),
    retry: false,
  })
  if (summary.isPending) return <p role="status">Loading account totals…</p>
  if (summary.isError) return <AuthError message={errorText(summary.error)} />
  return <section className="account-card">
    <h2>Account overview</h2>
    <dl className="account-stats">
      <div><dt>Total accounts</dt><dd>{summary.data.total_accounts}</dd></div>
      <div><dt>Verified accounts</dt><dd>{summary.data.verified_accounts}</dd></div>
    </dl>
  </section>
}

export function AdminDashboard() {
  return <Protected role="admin">{account => <section className="wrap account-dashboard">
    <DashboardHeading title="Administrator dashboard" description={account.email ?? 'Administrator account'} />
    <AdminSummary />
  </section>}</Protected>
}
