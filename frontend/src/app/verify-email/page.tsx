'use client'
import Link from 'next/link'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { CheckCircle2, MailOpen, LoaderCircle } from 'lucide-react'
import { submitAuth, type Flow } from '@/modules/fatima/services/auth'
type Pending = Flow & { masked: string; sent: number; message?: string }
export default function Verify() {
  const [flow, setFlow] = useState<Pending | null>(null)
  const [digits, setDigits] = useState<string[]>(Array(6).fill(''))
  const [now, setNow] = useState(Date.now)
  const [error, setError] = useState(''),
    [notice, setNotice] = useState(''),
    [busy, setBusy] = useState(false),
    [success, setSuccess] = useState(false)
  const inputs = useRef<(HTMLInputElement | null)[]>([])
  useEffect(() => {
    let data: Pending
    try {
      data = JSON.parse(sessionStorage.getItem('verification') ?? 'null')
      if (!data || typeof data.flowId !== 'string' || !Number.isFinite(data.sent) ||
          !['SIGNUP', 'RECOVERY'].includes(data.purpose) || typeof data.masked !== 'string') throw Error()
    } catch {
      window.location.replace('/sign-in')
      return
    }
    setFlow(data)
    setNotice(data.message ?? 'Verification code sent successfully.')
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [])
  useEffect(() => {
    if (success) {
      const timer = setTimeout(() => window.location.replace('/sign-in'), 2000)
      return () => clearTimeout(timer)
    }
  }, [success])
  if (!flow)
    return (
      <main className="auth-wrap">
        <LoaderCircle className="spin" />
      </main>
    )
  const remaining = Math.max(0, Math.ceil((flow.sent + 60000 - now) / 1000))
  const expired = now >= flow.sent + 300000
  const recovery = flow.purpose === 'RECOVERY'
  const change = recovery ? '/forgot-password' : '/sign-up'
  function fill(i: number, text: string) {
    const value = text.replace(/\D/g, '').slice(0, 6)
    if (value.length === 6) i = 0
    else if (value.length === 2 && digits[i] && value.startsWith(digits[i])) {
      fill(i, value.slice(-1))
      return
    }
    const next = [...digits]
    if (!value) next[i] = ''
    else
      [...value].forEach((v, j) => {
        if (i + j < 6) next[i + j] = v
      })
    setDigits(next)
    setError('')
    inputs.current[Math.min(i + value.length, 5)]?.focus()
  }
  async function send(e: FormEvent, again = false) {
    e.preventDefault()
    if (!flow || busy || expired || (again ? remaining : digits.join('').length !== 6)) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      const { flowId, purpose } = flow
      if (again) {
        await submitAuth('resend', { flowId, purpose })
        const next = { ...flow, sent: Date.now() }
        sessionStorage.setItem('verification', JSON.stringify(next))
        setFlow(next)
        setDigits(Array(6).fill(''))
        setNotice('A new verification code has been sent.')
        inputs.current[0]?.focus()
      } else {
        await submitAuth('verify', { flowId, purpose, code: digits.join('') })
        sessionStorage.removeItem('verification')
        if (recovery) window.location.replace('/reset-password')
        else setSuccess(true)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Please try again.')
    } finally {
      setBusy(false)
    }
  }
  return (
    <main className="auth-wrap">
      <section className="auth-card verify">
        {success ? (
          <>
            <CheckCircle2 className="celebrate" />
            <h1>Email verified successfully!</h1>
            <p>Your account is ready. Opening sign in…</p>
            <Link href="/sign-in">Sign In</Link>
          </>
        ) : (
          <>
            <MailOpen className="mail-art" />
            <h1>Verify Your Email</h1>
            <p>
              Enter the six-digit {recovery ? 'password reset' : 'registration'} code for{' '}
              <strong>{flow.masked}</strong>. It expires in five minutes.
            </p>
            {notice && !expired && (
              <p role="status" className="positive">
                {notice}
              </p>
            )}
            <form onSubmit={send} method="post">
              <div className="digits">
                {digits.map((v, i) => (
                  <input
                    key={i}
                    aria-label={'Digit ' + (i + 1)}
                    autoFocus={!i}
                    inputMode="numeric"
                    autoComplete={i === 0 ? 'one-time-code' : 'off'}
                    ref={(el) => {
                      inputs.current[i] = el
                    }}
                    value={v}
                    onFocus={(e) => e.target.select()}
                    onChange={(e) => fill(i, e.target.value)}
                    onPaste={(e) => {
                      e.preventDefault()
                      fill(i, e.clipboardData.getData('text'))
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Backspace' && !v && i) {
                        e.preventDefault()
                        fill(i - 1, '')
                      }
                      if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
                        e.preventDefault()
                        inputs.current[i + (e.key === 'ArrowLeft' ? -1 : 1)]?.focus()
                      }
                    }}
                  />
                ))}
              </div>
              {(expired || error) && (
                <p className="form-error" role="alert">
                  {expired ? 'Your verification code has expired.' : error}
                </p>
              )}
              <button
                className="button button-primary"
                aria-busy={busy} disabled={expired || busy || digits.join('').length !== 6}
              >
                {busy ? <LoaderCircle className="spin" /> : recovery ? 'Verify code' : 'Verify Email'}
              </button>
            </form>
            {!expired && (
              <button className="link-button" disabled={busy || remaining > 0} onClick={(e) => send(e, true)}>
                Resend OTP {remaining > 0 && 'in ' + remaining + 's'}
              </button>
            )}
            <Link href={change} onClick={() => sessionStorage.removeItem('verification')}>
              {expired ? 'Start again' : 'Change Email'}
            </Link>
          </>
        )}
      </section>
    </main>
  )
}
