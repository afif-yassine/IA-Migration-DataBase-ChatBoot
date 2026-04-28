import React, { createContext, useContext, useEffect, useState } from 'react'

type Theme = 'midnight' | 'glass' | 'ocean'
type Font = 'inter' | 'outfit' | 'roboto'

interface ThemeContextType {
  theme: Theme
  font: Font
  setTheme: (t: Theme) => void
  setFont: (f: Font) => void
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined)

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [theme, setTheme] = useState<Theme>(() => (localStorage.getItem('app-theme') as Theme) || 'midnight')
  const [font, setFont] = useState<Font>(() => (localStorage.getItem('app-font') as Font) || 'inter')

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme)
    localStorage.setItem('app-theme', theme)
  }, [theme])

  useEffect(() => {
    document.documentElement.setAttribute('data-font', font)
    localStorage.setItem('app-font', font)
  }, [font])

  return (
    <ThemeContext.Provider value={{ theme, font, setTheme, setFont }}>
      {children}
    </ThemeContext.Provider>
  )
}

export function useTheme() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useTheme must be used within ThemeProvider')
  return context
}
