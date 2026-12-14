'use client'
import { useState } from 'react'
import { Eye, EyeOff, CheckCircle2, Circle } from 'lucide-react'

export function rules(value: string) {
  return [
    ['Minimum 8 characters', Array.from(value).length >= 8],
    ['One uppercase letter', /[A-Z]/.test(value)],
    ['One lowercase letter', /[a-z]/.test(value)],
    ['One number', /\d/.test(value)],
    ['One special character', /[^\p{L}\p{N}\s]/u.test(value)],
  ] as const
}
function strength(value: string) {
  const length = Array.from(value).length
  const variety = rules(value)
    .slice(1)
    .filter(([, ok]) => ok).length
  const pattern =
    /(.)\1{2}|(.{2,6})\2\2|1234|4321|abcd|qwert|asdf|password|p@ssw|letmein|welcome|admin|foundry|iloveyou|football|changeme|monkey|passw0rd/i.test(
      value,
    )
  if (length < 8) return [0, 'Your password is too short.'] as const
  if (pattern || new Set(value).size < 7) return [1, 'Avoid common password patterns.'] as const
  if (variety < 4 || length < 12) return [2, 'Add more characters and variety to improve strength.'] as const
  return [length >= 16 && new Set(value).size >= 12 ? 4 : 3, 'Your password is strong.'] as const
}
export function PasswordField({
  name,
  label,
  value,
  change,
  current = false,
}: {
  name: string
  label: string
  value: string
  change: (v: string) => void
  current?: boolean
}) {
  const [shown, setShown] = useState(false)
  return (
    <div className="password-field">
      <label htmlFor={name}>{label}</label>
      <div>
        <input
          name={name}
          id={name}
          value={value}
          onChange={(e) => change(e.target.value)}
          autoComplete={current ? 'current-password' : 'new-password'}
          type={shown ? 'text' : 'password'}
          required
        />
        <button
          type="button"
          aria-label={(shown ? 'Hide ' : 'Show ') + label.toLowerCase()}
          aria-pressed={shown}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff /> : <Eye />}
        </button>
      </div>
    </div>
  )
}
export function Strength({ value }: { value: string }) {
  const [score, hint] = strength(value)
  return (
    <div className="security-check">
      <div className="meter" data-level={score} aria-live="polite">
        <span>
          <i style={{ width: value ? (score + 1) * 20 + '%' : '0%' }} />
        </span>
        {value && (
          <>
            <b>{['Very Weak', 'Weak', 'Medium', 'Strong', 'Very Strong'][score]}</b>
            <small>{hint}</small>
          </>
        )}
      </div>
      <ul>
        {rules(value).map(([text, ok]) => (
          <li key={text} className={ok ? 'positive' : ''}>
            {ok ? <CheckCircle2 /> : <Circle />}
            {text}
          </li>
        ))}
      </ul>
      {value.length > 1024 && <p role="alert">Use at most 1024 characters.</p>}
    </div>
  )
}
