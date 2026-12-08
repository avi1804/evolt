import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, KeyRound, Mail, MailCheck } from 'lucide-react'
import { useEffect, useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { Button } from '../components/ui/button'
import { ApiError } from '../lib/live'
import { errorText, sendAccountRequest, sessionKey } from './client'
import { AuthError, AuthHeading, AuthResult, AuthSubmit, Field, PasswordStrength, useEmailLink } from './components'
import { emailField, newPassword } from './entry'
import type { EntryState } from './entry'

const emailForm = z.object({ email: emailField })
const resetForm = z.object({
  password: newPassword,
  confirm: z.string().min(1, 'Confirm your password.'),
}).refine(data => data.password === data.confirm, { path: ['confirm'], message: 'Passwords do not match.' })

function BackToSignIn() {
  return <Link className="auth-inline auth-back-to-signin" to="/signin"><ArrowLeft size={16} aria-hidden="true" /> Back to Sign In</Link>
}

export function ForgotPassword() {
  const [sent, setSent] = useState(false)
  const form = useForm({ resolver: zodResolver(emailForm), defaultValues: { email: '' } })
  const { errors, isSubmitting } = form.formState
  const submit = form.handleSubmit(async ({ email }) => {
    form.clearErrors('root')
    try {
      await sendAccountRequest('/password/forgot', { email })
      setSent(true)
    } catch (error) {
      form.setError('root', { message: errorText(error) })
    }
  })
  if (sent) return <AuthResult icon={<MailCheck size={25} />}>
    <AuthHeading title="Check your inbox." description="If an EVOLT account matches that address, we’ll send a password reset link." />
    <BackToSignIn />
  </AuthResult>
  return <>
    <AuthHeading title="Forgot your password?" description="No worries. We’ll help you get back on the road." />
    <form className="auth-form" onSubmit={submit} noValidate>
      <Field type="email" label="Email address" field={form.register('email')} error={errors.email?.message} autoComplete="email" maxLength={254} />
      <AuthError message={errors.root?.message} />
      <AuthSubmit busy={isSubmitting} label="Send Reset Link" busyLabel="Sending link…" />
    </form>
    <BackToSignIn />
  </>
}

function ResendVerification({ initialEmail, initialCooldown, failure }: {
  initialEmail: string
  initialCooldown: number
  failure?: string
}) {
  const form = useForm({ resolver: zodResolver(emailForm), defaultValues: { email: initialEmail } })
  const [until, setUntil] = useState(initialCooldown)
  const [clock, setClock] = useState(Date.now)
  const [sent, setSent] = useState(false)
  const seconds = Math.max(0, Math.ceil((until - clock) / 1000))
  const { errors, isSubmitting } = form.formState
  const cooling = seconds > 0
  useEffect(() => {
    if (!cooling) return
    const timer = window.setInterval(() => setClock(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [cooling])

  const submit = form.handleSubmit(async ({ email }) => {
    if (cooling) return
    form.clearErrors('root')
    try {
      await sendAccountRequest('/verification/resend', { email })
      const now = Date.now()
      setClock(now)
      setUntil(now + 60_000)
      setSent(true)
    } catch (error) {
      form.setError('root', { message: errorText(error) })
    }
  })
  return <AuthResult icon={<Mail size={25} />}>
    <AuthHeading title={failure ? 'Request a new link.' : 'Verify your email.'}
      description={failure ? 'Enter your email to request another verification link.' : 'Check your inbox for the link to finish setting up your account.'} />
    <AuthError message={failure} />
    <form className="auth-form" onSubmit={submit} noValidate>
      <Field type="email" label="Email address" field={form.register('email')} error={errors.email?.message} autoComplete="email" maxLength={254} />
      {sent && <p className="auth-success" role="status">If verification is pending, another link is on its way.</p>}
      <AuthError message={errors.root?.message} />
      <Button type="submit" className="auth-submit" disabled={isSubmitting || cooling} aria-busy={isSubmitting}>
        {isSubmitting ? 'Sending link…' : cooling ? 'Resend in ' + seconds + 's' : 'Resend verification email'}
      </Button>
    </form>
    <BackToSignIn />
  </AuthResult>
}

export function VerifyEmail() {
  const { token, supplied } = useEmailLink()
  const state = useLocation().state as EntryState | null
  if (!token && supplied) {
    return <ResendVerification initialEmail={state?.email ?? ''} initialCooldown={0} failure="This verification link is invalid." />
  }
  return <VerificationAttempt key={token} token={token} state={state} />
}

function VerificationAttempt({ token, state }: { token: string; state: EntryState | null }) {
  const [result, setResult] = useState<'ready' | 'working' | 'success' | 'invalid'>('ready')
  const [problem, setProblem] = useState('')

  async function confirm() {
    setProblem('')
    setResult('working')
    try {
      await sendAccountRequest('/verification/confirm', { token })
      setResult('success')
    } catch (error) {
      setProblem(errorText(error))
      setResult(error instanceof ApiError && error.status === 400 ? 'invalid' : 'ready')
    }
  }
  if (result === 'success') return <AuthResult icon={<Check size={26} />}>
    <AuthHeading title="Email verified." description="Your EVOLT account is ready. Sign in to start exploring." />
    <Button asChild className="auth-submit"><Link to="/signin" state={{ email: state?.email, from: state?.from }}>Continue to Sign In</Link></Button>
  </AuthResult>
  if (!token || result === 'invalid') {
    return <ResendVerification initialEmail={state?.email ?? ''} initialCooldown={state?.cooldownUntil ?? 0} failure={problem || undefined} />
  }
  return <AuthResult icon={<MailCheck size={26} />}>
    <AuthHeading title="Verify your email." description="Confirm this address if you created an EVOLT account." />
    <AuthError message={problem} />
    <Button type="button" className="auth-submit" disabled={result === 'working'} onClick={() => void confirm()}>
      {result === 'working' ? 'Verifying email…' : 'Verify Email'}
    </Button>
    <BackToSignIn />
  </AuthResult>
}

export function ResetPassword() {
  const { token } = useEmailLink()
  return <ResetAttempt key={token} token={token} />
}

function ResetAttempt({ token }: { token: string }) {
  const navigate = useNavigate()
  const client = useQueryClient()
  const strengthId = useId()
  const [stage, setStage] = useState<'checking' | 'ready' | 'invalid' | 'unavailable'>(token ? 'checking' : 'invalid')
  const [attempts, setAttempts] = useState(0)
  const form = useForm({ resolver: zodResolver(resetForm), mode: 'onTouched', defaultValues: { password: '', confirm: '' } })
  const { errors, isSubmitting } = form.formState
  useEffect(() => {
    if (!token) return
    const abort = new AbortController()
    void sendAccountRequest('/password/reset/check', { token }, 'POST', abort.signal).then(
      () => { if (!abort.signal.aborted) setStage('ready') },
      error => {
        if (!abort.signal.aborted) setStage(error instanceof ApiError && error.status === 400 ? 'invalid' : 'unavailable')
      },
    )
    return () => abort.abort()
  }, [token, attempts])

  const submit = form.handleSubmit(async ({ password }) => {
    form.clearErrors('root')
    try {
      await sendAccountRequest('/password/reset', { token, password })
      await client.invalidateQueries({ queryKey: sessionKey })
      void navigate('/signin', { replace: true, state: { passwordUpdated: true } })
    } catch (error) {
      if (error instanceof ApiError && error.status === 400) setStage('invalid')
      else form.setError('root', { message: errorText(error) })
    }
  })
  if (stage === 'checking') return <p className="auth-loading" role="status">Checking your reset link…</p>
  if (stage === 'invalid') return <AuthResult icon={<KeyRound size={26} />}>
    <AuthHeading title="Reset link unavailable." description="This link is invalid, has expired or was already used. Request a fresh link to continue." />
    <Button asChild className="auth-submit"><Link to="/forgot-password">Request a New Link</Link></Button>
    <BackToSignIn />
  </AuthResult>
  if (stage === 'unavailable') return <AuthResult icon={<KeyRound size={26} />}>
    <AuthHeading title="We couldn’t check your link." description="Check your connection and try again." />
    <Button type="button" className="auth-submit" onClick={() => { setStage('checking'); setAttempts(count => count + 1) }}>Try Again</Button>
    <BackToSignIn />
  </AuthResult>
  return <>
    <AuthHeading title="Reset your password." description="Choose a new password for your EVOLT account." />
    <form className="auth-form" onSubmit={submit} noValidate>
      <div>
        <Field label="New password" field={form.register('password')} error={errors.password?.message}
          type="password" autoComplete="new-password" maxLength={256} hintId={strengthId} />
        <PasswordStrength value={form.watch('password')} id={strengthId} />
      </div>
      <Field label="Confirm new password" field={form.register('confirm')} error={errors.confirm?.message}
        type="password" autoComplete="new-password" maxLength={256} />
      <AuthError message={errors.root?.message} />
      <AuthSubmit busy={isSubmitting} label="Reset Password" busyLabel="Resetting password…" />
    </form>
    <BackToSignIn />
  </>
}
