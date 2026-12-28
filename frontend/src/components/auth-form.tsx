'use client'
import { WaitStatus } from '@/components/loading'
import { dashboardFor } from '@/modules/fatima/dashboard'
import { useEffect, useState, type FormEvent } from 'react'
import Link from 'next/link'
import { CheckCircle2, LoaderCircle } from 'lucide-react'
import { Launch } from './launch'
import { PasswordField, Strength, rules } from '@/modules/fatima/components/password'
import { submitAuth, type Flow, type Mode } from '@/modules/fatima/services/auth'

const titles = {
  login: 'Sign in to Foundry.',
  register: 'Create your account.',
  'forgot-password': 'Forgot password?',
  'reset-password': 'Choose a new password',
}
export function AuthForm({ mode }: { mode: Mode }) {
  const signup = mode === 'register',
    forgot = mode === 'forgot-password',
    reset = mode === 'reset-password',
    pair = signup || reset
  const [password, setPassword] = useState(''),
    [confirm, setConfirm] = useState('')
  const [email, setEmail] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [success, setSuccess] = useState(false)
  const [state, setState] = useState<'idle' | 'checking' | 'taken' | 'free' | 'failed'>('idle')
  const normalized = email.trim().toLowerCase()
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)
  useEffect(() => {
    if (!signup || !valid) return
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      setState('checking')
      try {
        const { data } = await submitAuth<{ available: boolean }>(
          'email-availability',
          { email: normalized },
          controller.signal,
        )
        if (!controller.signal.aborted) setState(data.available ? 'free' : 'taken')
      } catch {
        if (!controller.signal.aborted) setState('failed')
      }
    }, 450)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [email, signup, normalized, valid])
  const blocked =
    busy ||
    (!reset && !valid) ||
    (signup && ['idle', 'checking', 'taken'].includes(state)) ||
    (pair && (!rules(password).every(([, ok]) => ok) || password !== confirm || password.length > 1024))
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (blocked) return
    setBusy(true)
    setError('')
    try {
      const fields = Object.fromEntries(new FormData(e.currentTarget))
      if (mode === 'login') {
        const { data } = await submitAuth<{ user: { role: string } }>(mode, fields)
        window.location.replace(dashboardFor(data.user.role))
        return
      }
      const { data } = await submitAuth<Flow>(mode, fields)
      if (reset) {
        setSuccess(true)
        return
      }
      const [local, domain] = normalized.split('@')
      sessionStorage.setItem(
        'verification',
        JSON.stringify({ ...data, masked: local[0] + '•••@' + domain, sent: Date.now() }),
      )
      window.location.assign('/verify-email')
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Please try again.'
      if (signup && message.includes('already exists')) setState('taken')
      else setError(message)
    } finally {
      setBusy(false)
    }
  }
  if (success)
    return (
      <main className="auth-wrap">
        <section className="auth-card verify">
          <CheckCircle2 className="celebrate" />
          <h1>Your password has been reset successfully.</h1>
          <Link href="/sign-in" className="button button-primary">
            Sign In
          </Link>
        </section>
      </main>
    )
  return (
    <main className="auth-wrap">
      <div className="auth-layout">
        <aside>
          <h2>
            {signup
              ? 'Your ideas belong here.'
              : pair || forgot
                ? 'A fresh start.'
                : 'Welcome back to Foundry.'}
          </h2>
          <Launch />
        </aside>
        <form noValidate={forgot} className="auth-card" onSubmit={submit} method="post">
          <span className="section-kicker">
            {signup ? 'Join the community' : mode === 'login' ? 'Welcome back' : 'Account recovery'}
          </span>
          <h1>{titles[mode]}</h1>
          {forgot && <p>Enter your account email to request a verification code.</p>}
          {signup && (
            <label>
              Your name
              <input name="name" autoComplete="name" minLength={2} maxLength={80} required />
            </label>
          )}
          {!reset && (
            <>
              <label>
                Email address
                <input
                  name="email"
                  type="email"
                  aria-describedby="email-status"
                  aria-invalid={!!email && (!valid || state === 'taken')}
                  autoComplete={signup ? 'email' : 'username'}
                  maxLength={254}
                  value={email}
                  required
                  onChange={(e) => {
                    setEmail(e.target.value)
                    setState('idle')
                    setError('')
                  }}
                />
              </label>
              <div id="email-status" className="inline-status" aria-live="polite">
                {email && !valid && (forgot ? 'Please enter a correct email address.' : 'Enter a valid email address.')}
                {signup && state === 'checking' && (
                  <span>
                    <LoaderCircle className="spin" /> Checking email…
                  </span>
                )}
                {state === 'free' && (
                  <span className="positive">
                    <CheckCircle2 /> Email is available.
                  </span>
                )}
                {state === 'taken' && (
                  <span role="alert">
                    An account already exists with this email address. Please{' '}
                    <Link href="/sign-in">sign in</Link> or{' '}
                    <Link href="/forgot-password">reset your password</Link>.
                  </span>
                )}
                {state === 'failed' && 'Availability check unavailable. We’ll check when you submit.'}
              </div>
            </>
          )}
          {!forgot && (
            <PasswordField
              name="password"
              label={reset ? 'New password' : 'Password'}
              current={!pair}
              value={password}
              change={setPassword}
            />
          )}
          {pair && (
            <>
              <Strength value={password} />
              <PasswordField
                name="confirmPassword"
                label={reset ? 'Confirm new password' : 'Confirm password'}
                value={confirm}
                change={setConfirm}
              />
              {confirm && (
                <span aria-live="polite" className={confirm === password ? 'positive' : 'inline-status'}>
                  {confirm === password ? (
                    <>
                      <CheckCircle2 /> Passwords match.
                    </>
                  ) : (
                    'Passwords do not match.'
                  )}
                </span>
              )}
            </>
          )}
          {signup && (
            <label>
              How will you participate?
              <select name="role" defaultValue="STUDENT">
                <option value="STUDENT">Student / project owner</option>
                <option value="BUYER">Buyer / interested user</option>
                <option value="COMMUNITY_MEMBER">Organization / community member</option>
              </select>
            </label>
          )}
          {mode === 'login' && <Link href="/forgot-password">Forgot Password?</Link>}
          {error && (
            <p className="form-error" role="alert">
              {error} {reset && <Link href="/forgot-password">Request another code</Link>}
            </p>
          )}
          {busy && <WaitStatus label="Processing your request…" />}
          <button className="button button-primary auth-submit" aria-busy={busy} disabled={blocked}>
            {busy ? (
              <>
                <LoaderCircle className="spin" /> Please wait…
              </>
            ) : signup ? (
              'Continue'
            ) : forgot ? (
              'Send verification code'
            ) : reset ? (
              'Reset password'
            ) : (
              'Sign in'
            )}
          </button>
          <p className="muted-copy">
            {mode === 'login' ? (
              <>
                New to Foundry? <Link href="/sign-up">Create an account</Link>
              </>
            ) : (
              <Link href="/sign-in">Back to sign in</Link>
            )}
          </p>
        </form>
      </div>
    </main>
  )
}
