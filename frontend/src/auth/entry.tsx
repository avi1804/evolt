import { zodResolver } from '@hookform/resolvers/zod'
import { useQueryClient } from '@tanstack/react-query'
import { ArrowRight } from 'lucide-react'
import { useId, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom'
import { z } from 'zod'
import { ApiError } from '../lib/live'
import { accountSchema, errorText, sendAccountRequest, sessionKey, useAccount } from './client'
import { AuthError, AuthHeading, AuthSubmit, Field, PasswordStrength } from './components'

export const emailField = z.string().trim().max(254).pipe(z.email('Enter a valid email address.'))
const passwordLength = (value: string) => Array.from(value).length
export const newPassword = z.string()
  .refine(value => passwordLength(value) >= 15, 'Use at least 15 characters.')
  .refine(value => passwordLength(value) <= 128, 'Use 128 characters or fewer.')

const signInForm = z.object({
  email: emailField,
  password: z.string().min(1, 'Enter your password.').refine(value => passwordLength(value) <= 128, 'Use 128 characters or fewer.'),
  remember: z.boolean(),
})
const signUpForm = z.object({
  full_name: z.string().trim().min(2, 'Enter your full name.').max(100),
  email: emailField,
  password: newPassword,
  confirm: z.string().min(1, 'Confirm your password.'),
  accept_terms: z.boolean().refine(value => value, 'Please accept the terms and privacy policy.'),
}).refine(data => data.password === data.confirm, { path: ['confirm'], message: 'Passwords do not match.' })
const signInResponse = z.object({ account: accountSchema })

const nonReturnPaths = new Set(['/signin', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/terms', '/privacy'])
const validReturnPath = (path?: string) =>
  path && path.startsWith('/') && !path.startsWith('//') && !nonReturnPaths.has(path.toLowerCase().replace(/\/$/, ''))
    ? path
    : undefined

export type EntryState = { email?: string; cooldownUntil?: number; passwordUpdated?: boolean; from?: string }

export function SignIn() {
  const location = useLocation()
  const state = location.state as EntryState | null
  const client = useQueryClient()
  const navigate = useNavigate()
  const account = useAccount()
  const [verificationEmail, setVerificationEmail] = useState('')
  const target = validReturnPath(state?.from) ?? '/'
  const form = useForm({
    resolver: zodResolver(signInForm),
    defaultValues: { email: state?.email ?? '', password: '', remember: false },
  })
  const { errors, isSubmitting } = form.formState
  if (account.data) return <Navigate to={target} replace />
  const submit = form.handleSubmit(async values => {
    form.clearErrors('root')
    setVerificationEmail('')
    try {
      const { account: signedIn } = signInResponse.parse(await sendAccountRequest('/signin', values))
      await client.cancelQueries({ queryKey: sessionKey })
      client.setQueryData(sessionKey, signedIn)
      client.removeQueries({ queryKey: ['operator', 'stations'] })
      void navigate(target, { replace: true })
    } catch (error) {
      form.setError('root', { message: errorText(error) })
      if (error instanceof ApiError && error.status === 403 && error.message.startsWith('Verify your email')) {
        setVerificationEmail(values.email)
      }
    }
  })
  return <>
    <AuthHeading title="Welcome back." description="Your next charge starts here." />
    {state?.passwordUpdated && <p className="auth-success" role="status">Password updated. Sign in with your new password.</p>}
    <form className="auth-form" onSubmit={submit} noValidate>
      <Field label="Email address" field={form.register('email')} error={errors.email?.message} type="email" autoComplete="email" maxLength={254} />
      <Field label="Password" field={form.register('password')} error={errors.password?.message} type="password" autoComplete="current-password" maxLength={256} />
      <div className="auth-form-row">
        <label className="auth-check"><input type="checkbox" {...form.register('remember')} /> <span>Remember me</span></label>
        <Link to="/forgot-password">Forgot password?</Link>
      </div>
      <AuthError message={errors.root?.message} />
      {verificationEmail && <Link className="auth-inline" to="/verify-email" state={{ email: verificationEmail, from: state?.from }}>Resend verification email <ArrowRight size={15} /></Link>}
      <AuthSubmit busy={isSubmitting} label="Sign In" busyLabel="Signing in…" />
    </form>
    <p className="auth-switch">Don’t have an account? <Link to="/signup" state={state?.from ? { from: state.from } : undefined}>Sign Up</Link></p>
  </>
}

export function SignUp() {
  const location = useLocation()
  const state = location.state as EntryState | null
  const navigate = useNavigate()
  const account = useAccount()
  const strengthId = useId()
  const termsId = useId()
  const target = validReturnPath(state?.from) ?? '/'
  const form = useForm({
    resolver: zodResolver(signUpForm),
    mode: 'onTouched',
    defaultValues: { full_name: '', email: '', password: '', confirm: '', accept_terms: false },
  })
  const { errors, isSubmitting } = form.formState
  if (account.data) return <Navigate to={target} replace />
  const submit = form.handleSubmit(async values => {
    form.clearErrors('root')
    try {
      await sendAccountRequest('/signup', {
        full_name: values.full_name, email: values.email, password: values.password, accept_terms: values.accept_terms,
      })
      form.reset()
      void navigate('/verify-email', {
        state: { email: values.email, cooldownUntil: Date.now() + 60_000, from: state?.from },
        replace: true,
      })
    } catch (error) {
      form.setError('root', { message: errorText(error) })
    }
  })
  return <>
    <AuthHeading title="Power up your journey." description="Join EVOLT and experience smarter EV charging." />
    <form className="auth-form" onSubmit={submit} noValidate>
      <Field label="Full name" field={form.register('full_name')} error={errors.full_name?.message} autoComplete="name" maxLength={100} />
      <Field label="Email address" field={form.register('email')} error={errors.email?.message} type="email" autoComplete="email" maxLength={254} />
      <div>
        <Field label="Password" field={form.register('password')} error={errors.password?.message}
          type="password" autoComplete="new-password" maxLength={256} hintId={strengthId} />
        <PasswordStrength value={form.watch('password')} id={strengthId} />
      </div>
      <Field label="Confirm password" field={form.register('confirm')} error={errors.confirm?.message}
        type="password" autoComplete="new-password" maxLength={256} />
      <div>
        <div className="auth-agreement">
          <input id={termsId} type="checkbox" {...form.register('accept_terms')}
            aria-invalid={!!errors.accept_terms} aria-describedby={errors.accept_terms ? termsId + '-error' : undefined} />
          <span className="auth-agreement-text">
            <label htmlFor={termsId}>I agree to the</label>{' '}
            <Link to="/terms" target="_blank" rel="noopener">Terms of Service</Link> and{' '}
            <Link to="/privacy" target="_blank" rel="noopener">Privacy Policy</Link>.
          </span>
        </div>
        {errors.accept_terms && <p id={termsId + '-error'} className="auth-field-error">{errors.accept_terms.message}</p>}
      </div>
      <AuthError message={errors.root?.message} />
      <AuthSubmit busy={isSubmitting} label="Create Account" busyLabel="Creating account…" />
    </form>
    <p className="auth-switch">Already have an account? <Link to="/signin" state={state?.from ? { from: state.from } : undefined}>Sign In</Link></p>
  </>
}
