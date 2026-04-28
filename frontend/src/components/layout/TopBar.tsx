import { useLocation } from 'react-router-dom'
import { Search, Palette } from 'lucide-react'
import { useState } from 'react'
import { useTheme } from '../../contexts/ThemeContext'

const PAGE_META: Record<string, { title: string; sub: string }> = {
  '/dashboard':  { title: 'Tableau de bord',    sub: 'Vue d\'ensemble' },
  '/products':   { title: 'Produits',            sub: 'Catalogue' },
  '/suppliers':  { title: 'Fournisseurs',        sub: 'Gestion partenaires' },
  '/packs':      { title: 'Packs & Offres',      sub: 'Offres commerciales' },
  '/import':     { title: "Centre d'import",     sub: 'Fichiers Excel' },
  '/categories': { title: 'Catégories',          sub: 'Arborescence' },
  '/reports':    { title: 'Rapports',            sub: 'Analytique' },
  '/settings':   { title: 'Paramètres',          sub: 'Configuration' },
}

export default function TopBar() {
  const location = useLocation()
  const [search, setSearch] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const { theme, font, setTheme, setFont } = useTheme()
  const meta = PAGE_META[location.pathname] ?? { title: 'TVIS Catalog', sub: '' }

  return (
    <header
      className="glass-panel"
      style={{
        height: 64,
        display: 'flex',
        alignItems: 'center',
        gap: 24,
        padding: '0 32px',
        borderBottom: '1px solid var(--border)',
        zIndex: 50,
      }}
    >
      <div style={{ flexShrink: 0 }}>
        <h1 style={{ fontSize: 18, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.02em', lineHeight: 1.2 }}>
          {meta.title}
        </h1>
        <p style={{ fontSize: 12, color: 'var(--accent-light)', fontWeight: 500 }}>{meta.sub}</p>
      </div>

      <div style={{ width: 1, height: 24, background: 'var(--border)', flexShrink: 0 }} />

      <div style={{ flex: 1, maxWidth: 400, position: 'relative' }}>
        <Search size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Recherche globale (⌘K)"
          style={{
            width: '100%', background: 'rgba(0,0,0,0.2)', border: '1px solid var(--border-subtle)',
            borderRadius: 12, fontSize: 14, color: 'var(--text-primary)', padding: '10px 14px 10px 38px',
            outline: 'none', transition: 'all 0.2s',
          }}
          onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--accent)'; e.currentTarget.style.boxShadow = '0 0 0 3px var(--accent-dim)' }}
          onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--border-subtle)'; e.currentTarget.style.boxShadow = 'none' }}
        />
      </div>

      <div style={{ flex: 1 }} />

      <div style={{ display: 'flex', alignItems: 'center', gap: 16, position: 'relative' }}>
        <button
          onClick={() => setShowSettings(!showSettings)}
          style={{
            background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 10,
            padding: 8, color: 'var(--text-secondary)', cursor: 'pointer', transition: 'all 0.2s'
          }}
          onMouseEnter={(e) => { e.currentTarget.style.color = 'var(--accent-light)' }}
          onMouseLeave={(e) => { e.currentTarget.style.color = 'var(--text-secondary)' }}
        >
          <Palette size={18} />
        </button>

        {showSettings && (
          <div style={{
            position: 'absolute', top: '100%', right: 0, marginTop: 8, width: 220,
            background: 'var(--bg-elevated)', border: '1px solid var(--border-strong)',
            borderRadius: 12, padding: 16, boxShadow: '0 10px 30px rgba(0,0,0,0.5)', zIndex: 100
          }}>
            <h4 style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase' }}>Thème</h4>
            <div style={{ display: 'flex', gap: 8, marginBottom: 16 }}>
              {(['midnight', 'glass', 'ocean'] as const).map(t => (
                <button
                  key={t} onClick={() => setTheme(t)}
                  style={{
                    flex: 1, padding: '6px 0', fontSize: 11, borderRadius: 6, cursor: 'pointer',
                    background: theme === t ? 'var(--accent)' : 'var(--bg-hover)',
                    color: theme === t ? '#fff' : 'var(--text-secondary)',
                    border: 'none', fontWeight: 600
                  }}
                >{t}</button>
              ))}
            </div>

            <h4 style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', marginBottom: 8, textTransform: 'uppercase' }}>Police</h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {(['inter', 'outfit', 'roboto'] as const).map(f => (
                <button
                  key={f} onClick={() => setFont(f)}
                  style={{
                    padding: '6px 10px', fontSize: 13, borderRadius: 6, cursor: 'pointer', textAlign: 'left',
                    background: font === f ? 'var(--bg-active)' : 'transparent',
                    color: font === f ? 'var(--accent-light)' : 'var(--text-primary)',
                    border: 'none'
                  }}
                >{f.charAt(0).toUpperCase() + f.slice(1)}</button>
              ))}
            </div>
          </div>
        )}

        <div style={{ width: 1, height: 24, background: 'var(--border)' }} />

        <div style={{
          width: 36, height: 36, borderRadius: 12, background: 'linear-gradient(135deg, var(--accent) 0%, var(--accent-light) 100%)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 700, color: '#fff', cursor: 'pointer',
          boxShadow: '0 4px 12px var(--accent-dim)'
        }}>YA</div>
      </div>
    </header>
  )
}
