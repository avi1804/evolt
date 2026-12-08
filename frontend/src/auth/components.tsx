import { ArrowLeft, Eye, EyeOff, LoaderCircle } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { UseFormRegisterReturn } from 'react-hook-form'
import { Link, Outlet, useLocation } from 'react-router-dom'
import { Button } from '../components/ui/button'
import { useAccount } from './client'
import './style.css'

const slide = { duration: .2, ease: [.22, 1, .36, 1] as const }

export function AuthLayout() {
  const { pathname } = useLocation()
  const account = useAccount()
  const reduce = useReducedMotion()
  const content = useRef<HTMLDivElement>(null)
  useEffect(() => { content.current?.focus({ preventScroll: true }) }, [pathname])

  return <div className="auth-layout">
    <aside className="auth-visual">
      <Link className="auth-brand auth-brand-desktop" to="/" aria-label="EVOLT home">
        <img src="/brand/wordmark.png" width="132" height="42" alt="EVOLT" />
      </Link>
      <div className="auth-graphic" aria-hidden="true">
        <div className="auth-grid" />
        <div className="auth-ring" />
        <div className="auth-disc" />
        <img src="/brand/charger.png" width="600" height="760" loading="lazy" decoding="async" alt="" />
      </div>
    </aside>
    <div className="auth-body">
      <div className="auth-inner">
        <Link className="auth-brand auth-brand-mobile" to="/" aria-label="EVOLT home">
          <motion.img src="/brand/wordmark.png" alt="EVOLT" width="110" height="35"
            initial={reduce ? false : { opacity: 0 }} animate={{ opacity: 1 }} transition={slide} />
        </Link>
        {account.data && <Link className="auth-back" to="/"><ArrowLeft size={16} aria-hidden="true" /> Back to EVOLT</Link>}
        <motion.div ref={content} className="auth-content" key={pathname} tabIndex={-1}
          initial={reduce ? false : { opacity: 0, y: 5 }} animate={{ opacity: 1, y: 0 }} transition={slide}>
          <Outlet />
        </motion.div>
      </div>
    </div>
  </div>
}

export function AuthHeading({ title, description }: { title: string; description?: string }) {
  return <header className="auth-heading">
    <h1>{title}</h1>
    {description && <p>{description}</p>}
  </header>
}

type FieldProps = {
  label: string
  field: UseFormRegisterReturn
  error?: string
  type?: 'text' | 'email' | 'password'
  autoComplete?: string
  maxLength?: number
  hintId?: string
}

export function Field({ label, field, error, type = 'text', autoComplete, maxLength, hintId }: FieldProps) {
  const id = useId()
  const [visible, setVisible] = useState(false)
  const message = id + '-message'
  const passwordName = label.startsWith('Confirm') ? 'password confirmation' : label.toLowerCase()
  return <div className="auth-field">
    <label htmlFor={id}>{label}</label>
    <div className="auth-input-wrap">
      <input {...field} id={id} data-slot="input" type={visible ? 'text' : type} autoComplete={autoComplete}
        inputMode={type === 'email' ? 'email' : undefined} autoCapitalize={type === 'text' ? undefined : 'none'}
        spellCheck={type === 'text' ? undefined : false} maxLength={maxLength}
        aria-invalid={!!error} aria-describedby={[error ? message : '', hintId].filter(Boolean).join(' ') || undefined} />
      {type === 'password' && <button type="button" className="auth-eye" onClick={() => setVisible(value => !value)}
        aria-label={(visible ? 'Hide ' : 'Show ') + passwordName} aria-controls={id}>
        {visible ? <EyeOff size={18} aria-hidden="true" /> : <Eye size={18} aria-hidden="true" />}
      </button>}
    </div>
    <div id={message} className={error ? 'auth-field-error' : 'auth-field-error auth-field-error-empty'} aria-live="polite">{error}</div>
  </div>
}

export function PasswordStrength({ value, id }: { value: string; id: string }) {
  const length = Array.from(value).length
  const diverse = new Set(value.toLowerCase()).size
  const level = !length ? 0 : length < 15 || diverse < 6 ? 1 : length < 22 || diverse < 10 ? 2 : 3
  const labels = ['Use at least 15 characters. A passphrase works well.', 'Weak password', 'Fair password', 'Strong password']
  return <div id={id} className="auth-strength">
    <div className={'auth-strength-meter level-' + level} aria-hidden="true"><i /><i /><i /></div>
    <p>{labels[level]}{level > 0 && length < 15 && ' · ' + (15 - length) + ' characters to go'}</p>
  </div>
}

export function AuthSubmit({ busy, label, busyLabel }: { busy: boolean; label: string; busyLabel: string }) {
  return <Button type="submit" className="auth-submit" disabled={busy} aria-busy={busy}>
    {busy && <LoaderCircle className="auth-spinner" size={17} aria-hidden="true" />}
    {busy ? busyLabel : label}
  </Button>
}

export function AuthError({ message }: { message?: string }) {
  return message ? <p className="auth-error" role="alert">{message}</p> : null
}

export function AuthResult({ children, icon }: { children: ReactNode; icon: ReactNode }) {
  const reduce = useReducedMotion()
  return <motion.div className="auth-result" initial={reduce ? false : { opacity: 0, y: 5 }}
    animate={{ opacity: 1, y: 0 }} transition={slide}>
    <div className="auth-result-icon" aria-hidden="true">{icon}</div>
    {children}
  </motion.div>
}

export function useEmailLink() {
  const { hash } = useLocation()
  const value = new URLSearchParams(hash.slice(1)).get('token')
  useEffect(() => {
    if (value !== null && new URLSearchParams(window.location.hash.slice(1)).has('token')) {
      window.history.replaceState(window.history.state, '', window.location.pathname + window.location.search)
    }
  }, [value])
  return { token: value && /^[A-Za-z0-9_-]{43}$/.test(value) ? value : '', supplied: value !== null }
}
