import { ArrowDownRight, ArrowRight, CircleUserRound, Compass, House, MapPin, MoveUpRight, Settings2 } from 'lucide-react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { type CSSProperties, lazy, Suspense, useEffect } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, NavLink, Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { useAccount } from './auth/client'
import { GlassSurface } from './components/GlassSurface'
import { Discovery } from './pages/discovery'
import './style.css'

const Operator = lazy(() => import('./pages/operator').then(module => ({ default: module.Operator })))
const AuthRoutes = lazy(() => import('./auth/routes'))
const DriverDashboard = lazy(() => import('./auth/dashboard').then(module => ({ default: module.DriverDashboard })))
const AdminDashboard = lazy(() => import('./auth/dashboard').then(module => ({ default: module.AdminDashboard })))
const authPaths = new Set(['/signin', '/signup', '/forgot-password', '/reset-password', '/verify-email', '/terms', '/privacy'])
const client = new QueryClient()
const navigation = [
  { label: 'Home', to: '/', icon: House },
  { label: 'Explore', to: '/explore', icon: Compass },
  { label: 'Operator', to: '/operator', icon: Settings2 },
  { label: 'Account', to: '/dashboard', icon: CircleUserRound },
] as const

function Navigation({ mobile = false }: { mobile?: boolean }) {
  const { pathname } = useLocation()
  const activeIndex = navigation.findIndex(({ to }) =>
    to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
  )

  return <nav className={mobile ? 'mobile-nav' : 'desktop-nav'} aria-label={mobile ? 'Mobile navigation' : 'Main navigation'}>
    {mobile && <GlassSurface />}
    {mobile && activeIndex >= 0 && (
      <span
        className="mobile-nav-indicator"
        aria-hidden="true"
        style={{ '--active-index': activeIndex } as CSSProperties}
      />
    )}
    {navigation.map(({ label, to, icon: Icon }) => <NavLink key={to} to={to} end>
      {mobile && <Icon size={20} aria-hidden="true" />}<span>{label}</span>
    </NavLink>)}
  </nav>
}

function Hero() {
  return <section className="hero">
    <div className="wrap hero-inner">
      <div className="hero-copy">
        <p className="hero-location"><MapPin size={15} aria-hidden="true" /> Ahmedabad charging demo</p>
        <h1>Find your<br /><span>next charge.</span></h1>
        <p className="hero-description">See which EV chargers are free, what plug they use, and where to go across Ahmedabad.</p>
        <NavLink to="/explore" className="button primary">Find chargers <MoveUpRight size={17} aria-hidden="true" /></NavLink>
      </div>
      <div className="hero-visual" aria-hidden="true">
        <div className="hero-grid" />
        <div className="orbit orbit-outer" /><div className="orbit orbit-inner" />
        <div className="hero-halo" />
        <img className="hero-bolt" src="/brand/bolt.png" alt="" width="120" height="174" />
        <img className="hero-charger" src="/brand/charger.png" alt="" fetchPriority="high" />
        <ArrowDownRight className="hero-corner" size={22} />
      </div>
    </div>
  </section>
}

function AppShell() {
  return <>
    <a className="skip-link" href="#main">Skip to content</a>
    <header className="topbar">
      <div className="wrap topbar-inner">
        <NavLink className="brand" to="/" aria-label="Evolt home"><img src="/brand/wordmark.png" alt="Evolt" width="110" /></NavLink>
        <Navigation />
        <span className="city"><MapPin size={15} aria-hidden="true" /> Ahmedabad, IN</span>
      </div>
    </header>
    <main id="main">
      <Routes>
        <Route index element={<><Hero /><Discovery embedded /></>} />
        <Route path="explore" element={<Discovery />} />
        <Route path="operator" element={<Suspense fallback={<p className="wrap" role="status">Loading operator console…</p>}><Operator /></Suspense>} />
        <Route path="dashboard" element={<Suspense fallback={<p className="wrap" role="status">Loading your account…</p>}><DriverDashboard /></Suspense>} />
        <Route path="admin" element={<Suspense fallback={<p className="wrap" role="status">Loading your account…</p>}><AdminDashboard /></Suspense>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </main>
    <footer className="site-footer"><div className="wrap"><span>EVOLT · Ahmedabad simulation</span><NavLink to="/explore">Find a charger <ArrowRight size={14} aria-hidden="true" /></NavLink></div></footer>
    <Navigation mobile />
  </>
}

function ProtectedApp() {
  const { pathname, search } = useLocation()
  const account = useAccount()

  if (account.isPending) {
    return <>
      <a className="skip-link" href="#main">Skip to content</a>
      <main id="main" className="auth-gate"><p className="wrap" role="status">Checking your session…</p></main>
    </>
  }

  if (account.isError) {
    return <>
      <a className="skip-link" href="#main">Skip to content</a>
      <main id="main" className="auth-gate"><div className="wrap auth-gate-error">
        <p role="alert">We couldn’t check your session.</p>
        <div className="auth-gate-actions">
          <button type="button" className="button primary" onClick={() => void account.refetch()}>Try Again</button>
          <NavLink className="button tertiary" to="/signin">Sign In</NavLink>
        </div>
      </div></main>
    </>
  }

  if (!account.data) {
    const from = pathname !== '/' ? pathname + search : undefined
    return <Navigate to="/signin" replace state={from ? { from } : undefined} />
  }

  return <AppShell />
}

function App() {
  const { pathname } = useLocation()
  useEffect(() => { window.scrollTo({ top: 0, behavior: 'instant' }) }, [pathname])

  const normalized = pathname.toLowerCase().replace(/\/$/, '')
  if (authPaths.has(normalized)) {
    return <>
      <a className="skip-link" href="#main">Skip to content</a>
      <main id="main" className="auth-main">
        <Suspense fallback={<p className="wrap" role="status">Loading account access…</p>}><AuthRoutes /></Suspense>
      </main>
    </>
  }

  if (normalized === '/operator') return <AppShell />

  return <ProtectedApp />
}

createRoot(document.getElementById('root')!).render(<QueryClientProvider client={client}>
  <BrowserRouter><App /></BrowserRouter>
</QueryClientProvider>)
