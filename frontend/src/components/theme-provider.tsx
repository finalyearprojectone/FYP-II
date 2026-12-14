'use client'

import { createContext, useContext, useEffect, useMemo, useState } from 'react'
import type { ReactNode } from 'react'

type ThemeContextValue = { dark: boolean; toggleTheme: () => void }
const ThemeContext = createContext<ThemeContextValue | null>(null)

function applyTheme(dark: boolean) {
  document.documentElement.classList.toggle('dark', dark)
  document.documentElement.classList.toggle('light', !dark)
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [dark, setDark] = useState(false)
  useEffect(() => {
    const saved = window.localStorage.getItem('foundry-theme')
    const next = saved ? saved === 'dark' : window.matchMedia('(prefers-color-scheme: dark)').matches
    setDark(next)
    applyTheme(next)
  }, [])
  const value = useMemo(
    () => ({
      dark,
      toggleTheme() {
        const next = !dark
        setDark(next)
        applyTheme(next)
        window.localStorage.setItem('foundry-theme', next ? 'dark' : 'light')
      },
    }),
    [dark],
  )
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used inside ThemeProvider.')
  return context
}
