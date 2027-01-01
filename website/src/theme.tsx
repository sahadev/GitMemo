import { useEffect, useSyncExternalStore, type ReactNode } from 'react'
import { ThemeContext, type Theme } from './theme-context'

const STORAGE_KEY = 'gitmemo-theme'
const listeners = new Set<() => void>()

function readStoredTheme(): Theme {
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (saved === 'light' || saved === 'dark') return saved
  } catch {
    // localStorage can be unavailable in private / restricted contexts
  }
  return 'light'
}

function subscribe(callback: () => void) {
  listeners.add(callback)
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY) callback()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(callback)
    window.removeEventListener('storage', onStorage)
  }
}

function notify() {
  listeners.forEach((listener) => listener())
}

function getClientTheme(): Theme {
  return readStoredTheme()
}

function getServerTheme(): Theme {
  return 'light'
}

function writeTheme(theme: Theme) {
  try {
    window.localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // ignore write failures
  }
  notify()
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  // useSyncExternalStore uses getServerTheme during SSR + hydration, then
  // switches to the stored preference after hydration without mismatches.
  const theme = useSyncExternalStore(subscribe, getClientTheme, getServerTheme)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
  }, [theme])

  const setTheme = (next: Theme) => {
    document.documentElement.setAttribute('data-theme', next)
    writeTheme(next)
  }

  const toggleTheme = () => {
    setTheme(theme === 'dark' ? 'light' : 'dark')
  }

  return (
    <ThemeContext.Provider value={{ theme, setTheme, toggleTheme }}>
      {children}
    </ThemeContext.Provider>
  )
}
