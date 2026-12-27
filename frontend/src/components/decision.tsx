'use client'
import { createContext, useCallback, useContext, useRef, useState } from 'react'
import type { ReactNode } from 'react'
type Question = { title: string; action: string; field?: string; max?: number; min?: number }
const Context = createContext<(q: Question) => Promise<string | null>>(async () => null)
export const useDecision = () => useContext(Context)
export function Decisions({ children }: { children: ReactNode }) {
  const modal = useRef<HTMLDialogElement>(null)
  const resolve = useRef<(value: string | null) => void>(() => {})
  const [q, set] = useState<Question>()
  const ask = useCallback((question: Question) => {
    set(question)
    return new Promise<string | null>((done) => {
      resolve.current = done
      requestAnimationFrame(() => {
        const dialog = modal.current
        if (dialog) {
          dialog.returnValue = ''
          dialog.showModal()
        }
      })
    })
  }, [])
  return (
    <Context.Provider value={ask}>
      {children}
      <dialog
        ref={modal}
        aria-labelledby="question"
        className="prompt"
        onClose={(e) => {
          const dialog = e.currentTarget
          const form = dialog.querySelector('form')!
          resolve.current(dialog.returnValue === 'ok' ? String(new FormData(form).get('answer') ?? '') : null)
          form.reset()
        }}
      >
        <form method="dialog" className="form-stack">
          <h2 id="question">{q?.title}</h2>
          {q?.field && (
            <label>
              {q.field}
              <textarea name="answer" minLength={q.min} maxLength={q.max} required={!!q.min} />
            </label>
          )}
          <div className="admin-actions">
            <button type="button" className="button button-secondary" onClick={() => modal.current?.close()}>
              Cancel
            </button>
            <button className="button button-primary" value="ok">
              {q?.action}
            </button>
          </div>
        </form>
      </dialog>
    </Context.Provider>
  )
}
