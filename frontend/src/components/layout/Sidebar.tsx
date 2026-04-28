import { NavLink, useLocation } from 'react-router-dom'
import {
  LayoutDashboard, Package, Truck, Gift,
  UploadCloud, Layers, BarChart2, Settings,
  ChevronLeft, ChevronRight, ChevronDown, FolderOpen, Database
} from 'lucide-react'
import { useState, useEffect } from 'react'
import { getCategoryTree } from '../../api/categories'
import type { Univers, Famille } from '../../types/category'

interface NavItem { label: string; to: string; icon: React.ReactNode; color: string }

const NAV_ITEMS: NavItem[] = [
  { label: 'Tableau de bord', to: '/dashboard',  icon: <LayoutDashboard size={16} />, color: '#3b82f6' },
  { label: 'Produits',        to: '/products',   icon: <Package size={16} />, color: '#8b5cf6' },
  { label: 'Fournisseurs',    to: '/suppliers',  icon: <Truck size={16} />, color: '#10b981' },
  { label: 'Packs & Offres',  to: '/packs',      icon: <Gift size={16} />, color: '#f59e0b' },
  { label: "Centre d'import", to: '/import',     icon: <UploadCloud size={16} />, color: '#ec4899' },
  { label: 'Catégories',      to: '/categories', icon: <Layers size={16} />, color: '#06b6d4' },
  { label: 'Rapports',        to: '/reports',    icon: <BarChart2 size={16} />, color: '#6366f1' },
  { label: 'Paramètres',      to: '/settings',   icon: <Settings size={16} />, color: '#64748b' },
]

export default function Sidebar() {
  const [collapsed, setCollapsed] = useState(false)
  const location = useLocation()
  const isProducts = location.pathname.startsWith('/products')
  
  const [tree, setTree] = useState<Univers[]>([])
  const [openUnivers, setOpenUnivers] = useState<number | null>(null)

  useEffect(() => {
    if (isProducts) {
      getCategoryTree().then(setTree).catch(console.error)
    }
  }, [isProducts])

  return (
    <aside
      style={{
        width: collapsed ? 70 : 250,
        background: 'var(--bg-surface)',
        borderRight: '1px solid var(--border)',
        transition: 'width 0.3s cubic-bezier(0.4, 0, 0.2, 1)',
        display: 'flex',
        flexDirection: 'column',
        height: '100vh',
        flexShrink: 0,
        overflow: 'hidden',
        position: 'relative',
        zIndex: 40,
      }}
    >
      {/* ── Logo Area ─────────────────────────────────── */}
      <div
        style={{
          height: 64, display: 'flex', alignItems: 'center', justifyContent: collapsed ? 'center' : 'flex-start',
          padding: collapsed ? 0 : '0 20px', flexShrink: 0,
        }}
      >
        <div style={{
          width: 32, height: 32, borderRadius: 10, background: 'linear-gradient(135deg, #0ea5e9 0%, #3b82f6 100%)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 14, fontWeight: 800,
          color: '#fff', boxShadow: '0 8px 24px rgba(59,130,246,0.3)', flexShrink: 0,
        }}>
          T
        </div>
        {!collapsed && (
          <div style={{ marginLeft: 12, minWidth: 0 }}>
            <h2 style={{ fontSize: 16, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px', lineHeight: 1 }}>TVIS</h2>
            <p style={{ fontSize: 10, color: 'var(--accent-light)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600 }}>Catalogue Pro</p>
          </div>
        )}
      </div>

      {/* ── Main Navigation ──────────────────────────────────── */}
      <nav style={{ flex: 1, overflowY: 'auto', padding: '12px 16px', display: 'flex', flexDirection: 'column', gap: 6 }}>
        {NAV_ITEMS.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            title={collapsed ? item.label : undefined}
            style={({ isActive }) => ({
              display: 'flex', alignItems: 'center', gap: 12, padding: '10px 14px',
              borderRadius: 10, textDecoration: 'none', transition: 'all 0.2s',
              background: isActive ? 'var(--bg-active)' : 'transparent',
              border: `1px solid ${isActive ? 'var(--border-strong)' : 'transparent'}`,
              justifyContent: collapsed ? 'center' : 'flex-start'
            })}
          >
            {({ isActive }) => (
              <>
                <div style={{
                  display: 'flex', alignItems: 'center', justifyContent: 'center', width: 28, height: 28, borderRadius: 8, flexShrink: 0,
                  background: isActive ? item.color : 'rgba(255,255,255,0.03)',
                  color: isActive ? '#fff' : item.color,
                  boxShadow: isActive ? `0 4px 12px ${item.color}40` : 'none',
                  transition: 'all 0.2s'
                }}>
                  {item.icon}
                </div>
                {!collapsed && (
                  <span style={{ fontSize: 13, fontWeight: isActive ? 600 : 500, color: isActive ? 'var(--text-primary)' : 'var(--text-secondary)' }}>
                    {item.label}
                  </span>
                )}
              </>
            )}
          </NavLink>
        ))}

        {/* ── Products Tree (Only shown when on Products page and not collapsed) ── */}
        {isProducts && !collapsed && tree.length > 0 && (
          <div style={{ marginTop: 24, padding: '0 8px', animation: 'fade-in 0.3s ease' }}>
            <h4 style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '1px', marginBottom: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Database size={12} /> Explorateur
            </h4>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              {tree.map(u => (
                <div key={u.id}>
                  <div
                    onClick={() => setOpenUnivers(openUnivers === u.id ? null : u.id)}
                    style={{
                      display: 'flex', alignItems: 'center', gap: 8, padding: '8px', borderRadius: 8,
                      cursor: 'pointer', background: openUnivers === u.id ? 'var(--bg-elevated)' : 'transparent',
                      color: openUnivers === u.id ? 'var(--accent-light)' : 'var(--text-secondary)',
                      transition: 'all 0.2s'
                    }}
                  >
                    <span style={{ fontSize: 16 }}>{u.icone}</span>
                    <span style={{ fontSize: 13, fontWeight: 500, flex: 1, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{u.nom}</span>
                    {openUnivers === u.id ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                  </div>
                  {openUnivers === u.id && (
                    <div style={{ paddingLeft: 32, marginTop: 4, display: 'flex', flexDirection: 'column', gap: 2 }}>
                      {u.familles.map((f: Famille) => (
                        <div key={f.id} style={{ display: 'flex', alignItems: 'center', gap: 6, padding: '6px', fontSize: 12, color: 'var(--text-muted)', cursor: 'pointer' }}
                             onMouseEnter={e => e.currentTarget.style.color = 'var(--text-primary)'}
                             onMouseLeave={e => e.currentTarget.style.color = 'var(--text-muted)'}>
                          <FolderOpen size={12} />
                          <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{f.nom}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </nav>

      {/* ── Collapse button ───────────────────────── */}
      <div style={{ padding: 12, borderTop: '1px solid var(--border)' }}>
        <button
          onClick={() => setCollapsed(c => !c)}
          style={{
            width: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 6,
            padding: '10px', borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)',
            color: 'var(--text-muted)', cursor: 'pointer', transition: 'all 0.2s',
          }}
          onMouseEnter={e => { e.currentTarget.style.color = 'var(--text-primary)'; e.currentTarget.style.background = 'var(--bg-hover)' }}
          onMouseLeave={e => { e.currentTarget.style.color = 'var(--text-muted)'; e.currentTarget.style.background = 'var(--bg-elevated)' }}
        >
          {collapsed ? <ChevronRight size={16} /> : (
            <>
              <ChevronLeft size={16} />
              <span style={{ fontSize: 12, fontWeight: 600 }}>Réduire le menu</span>
            </>
          )}
        </button>
      </div>
    </aside>
  )
}
