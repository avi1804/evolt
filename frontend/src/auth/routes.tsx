import { Link, Route, Routes } from 'react-router-dom'
import { AuthHeading, AuthLayout } from './components'
import { SignIn, SignUp } from './entry'
import { ForgotPassword, ResetPassword, VerifyEmail } from './recovery'

function Terms() {
  return <>
    <AuthHeading title="Terms of Service" description="EVOLT prototype · 7 December 2026" />
    <div className="auth-policy">
      <p>Use EVOLT to explore simulated chargers and station status. Verify charging availability with the station network before planning a trip.</p>
      <p>Keep your account credentials private and use operator tools only for stations assigned to your account.</p>
      <Link to="/signup">Back to Sign Up</Link>
    </div>
  </>
}

function Privacy() {
  return <>
    <AuthHeading title="Privacy Policy" description="EVOLT prototype · 7 December 2026" />
    <div className="auth-policy">
      <p>EVOLT stores your name, email, hashed password, verification and security records, and any EV details you choose to save. Your email is used for account verification and password recovery.</p>
      <p>Account sessions identify you while you’re signed in. Security events help investigate login and account changes. Contact the team running your EVOLT instance to ask about your account data.</p>
      <Link to="/signup">Back to Sign Up</Link>
    </div>
  </>
}

export default function AuthRoutes() {
  return <Routes><Route element={<AuthLayout />}>
    <Route path="/signin" element={<SignIn />} />
    <Route path="/signup" element={<SignUp />} />
    <Route path="/forgot-password" element={<ForgotPassword />} />
    <Route path="/reset-password" element={<ResetPassword />} />
    <Route path="/verify-email" element={<VerifyEmail />} />
    <Route path="/terms" element={<Terms />} />
    <Route path="/privacy" element={<Privacy />} />
  </Route></Routes>
}
