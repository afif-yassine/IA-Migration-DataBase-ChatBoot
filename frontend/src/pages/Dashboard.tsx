import { useEffect, useState } from 'react'
import { Package, Truck, FolderOpen, ArrowRight, RefreshCw, BarChart2, Star, Zap } from 'lucide-react'
import { Link } from 'react-router-dom'
import { getDashboard } from '../api/dashboard'
import type { DashboardData } from '../types/dashboard'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import { formatCurrency } from '../lib/utils'

/* ─── Bento Box Card Component ───────────────────────────────────────── */
function BentoCard({ children, style, className }: { children: React.ReactNode; style?: React.CSSProperties; className?: string }) {
  return (
    <div
      className={className}
      style={{
        background: 'var(--bg-surface)',
        borderRadius: 16,
        border: '1px solid var(--border-strong)',
        padding: 20,
        position: 'relative',
        overflow: 'hidden',
        boxShadow: '0 4px 16px rgba(0,0,0,0.1)',
        ...style
      }}
    >
      {children}
    </div>
  )
}

/* ─── Hero Stat Component ────────────────────────────────────────────── */
function HeroStat({ title, value, icon, gradient, delay }: { title: string; value: number | string; icon: React.ReactNode; gradient: string; delay: number }) {
  return (
    <BentoCard style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', animation: `fade-in 0.5s ease ${delay}s both` }}>
      {/* Background Glow */}
      <div style={{ position: 'absolute', top: -30, right: -30, width: 100, height: 100, background: gradient, filter: 'blur(50px)', opacity: 0.4, pointerEvents: 'none' }} />
      
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', zIndex: 10 }}>
        <div style={{
          width: 36, height: 36, borderRadius: 10, background: 'var(--bg-elevated)', border: '1px solid var(--border)',
          display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#fff', boxShadow: `0 4px 12px ${gradient}40`
        }}>
          {icon}
        </div>
      </div>
      <div style={{ marginTop: 16, zIndex: 10 }}>
        <p style={{ fontSize: 28, fontWeight: 800, color: 'var(--text-primary)', lineHeight: 1, letterSpacing: '-0.5px', marginBottom: 6, fontVariantNumeric: 'tabular-nums' }}>
          {value}
        </p>
        <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
          {title}
        </p>
      </div>
    </BentoCard>
  )
}

export default function Dashboard() {
  const [data, setData] = useState<DashboardData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    try { setLoading(true); setError(null); setData(await getDashboard()) }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  if (loading) return <LoadingState message="Initialisation du tableau de bord…" />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!data) return null

  const maxUnivers = Math.max(...data.par_univers.map(u => u.total), 1)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1400, paddingBottom: 40 }}>
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', animation: 'fade-in 0.3s ease' }}>
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px' }}>Vue d'ensemble</h2>
          <p style={{ fontSize: 13, color: 'var(--accent-light)', fontWeight: 500 }}>Statistiques en temps réel du catalogue</p>
        </div>
        <button
          onClick={load}
          style={{
            display: 'flex', alignItems: 'center', gap: 6, padding: '8px 14px', borderRadius: 8, fontSize: 13,
            background: 'var(--accent)', color: '#fff', border: 'none', fontWeight: 600, cursor: 'pointer',
            boxShadow: '0 2px 8px var(--accent-dim)', transition: 'all 0.2s'
          }}
        >
          <RefreshCw size={13} /> Actualiser
        </button>
      </div>

      {/* Bento Grid */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gridTemplateRows: 'auto auto', gap: 20 }}>
        
        {/* Row 1: 4 Hero Stats */}
        <HeroStat title="Total Produits" value={data.total_produits.toLocaleString('fr-FR')} icon={<Package size={18} />} gradient="#3b82f6" delay={0.1} />
        <HeroStat title="Fournisseurs" value={data.total_fournisseurs.toLocaleString('fr-FR')} icon={<Truck size={18} />} gradient="#10b981" delay={0.2} />
        <HeroStat title="Familles" value={data.total_familles.toLocaleString('fr-FR')} icon={<FolderOpen size={18} />} gradient="#f59e0b" delay={0.3} />
        
        {/* Special Highlight Card */}
        <BentoCard style={{ background: 'linear-gradient(135deg, var(--accent) 0%, #06b6d4 100%)', color: '#fff', display: 'flex', flexDirection: 'column', justifyContent: 'center', animation: 'fade-in 0.5s ease 0.4s both' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 16 }}>
            <div style={{ width: 40, height: 40, borderRadius: 12, background: 'rgba(255,255,255,0.2)', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Star size={20} fill="#fff" />
            </div>
            <h3 style={{ fontSize: 18, fontWeight: 700 }}>Catalogue Pro</h3>
          </div>
          <p style={{ fontSize: 14, opacity: 0.9, lineHeight: 1.5, marginBottom: 20 }}>
            Votre base de données est synchronisée et optimisée pour la performance ERP.
          </p>
          <button style={{ padding: '8px 16px', background: '#fff', color: 'var(--accent)', borderRadius: 8, fontWeight: 700, border: 'none', cursor: 'pointer', width: 'fit-content' }}>
            Voir les rapports
          </button>
        </BentoCard>

        {/* Row 2: Charts and Activity */}
        
        {/* Univers Chart (Spans 2 columns) */}
        <BentoCard style={{ gridColumn: 'span 2', animation: 'fade-in 0.5s ease 0.5s both' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <BarChart2 size={20} style={{ color: 'var(--accent-light)' }} />
              <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>Distribution par Univers</h3>
            </div>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {data.par_univers.map((u, i) => {
              const pct = Math.round((u.total / maxUnivers) * 100)
              const color = ['#3b82f6','#06b6d4','#10b981','#f59e0b','#8b5cf6','#ec4899'][i % 6]
              return (
                <div key={u.nom} style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 10, background: 'var(--bg-elevated)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 20, flexShrink: 0 }}>
                    {u.icone}
                  </div>
                  <div style={{ flex: 1 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6 }}>
                      <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{u.nom}</span>
                      <span style={{ fontSize: 13, fontWeight: 700, color: color }}>{u.total.toLocaleString('fr-FR')}</span>
                    </div>
                    <div style={{ height: 6, background: 'var(--bg-elevated)', borderRadius: 3, overflow: 'hidden' }}>
                      <div style={{ height: '100%', width: `${pct}%`, background: color, borderRadius: 3, transition: 'width 1s ease-out' }} />
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        </BentoCard>

        {/* Recent Activity Feed (Spans 2 columns) */}
        <BentoCard style={{ gridColumn: 'span 2', padding: 0, display: 'flex', flexDirection: 'column', animation: 'fade-in 0.5s ease 0.6s both' }}>
          <div style={{ padding: '16px 20px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottom: '1px solid var(--border)' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Zap size={16} style={{ color: '#f59e0b' }} />
              <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)' }}>Activité récente</h3>
            </div>
            <Link to="/products" style={{ fontSize: 12, fontWeight: 600, color: 'var(--accent-light)', display: 'flex', alignItems: 'center', gap: 4 }}>
              Tout voir <ArrowRight size={12} />
            </Link>
          </div>
          <div style={{ flex: 1, overflowY: 'auto' }}>
            {data.recents.map((p, i) => (
              <div key={p.id} style={{
                display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '12px 20px',
                borderBottom: i === data.recents.length - 1 ? 'none' : '1px solid var(--border-subtle)',
                transition: 'background 0.2s', cursor: 'pointer'
              }} onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-hover)'} onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <div style={{ width: 36, height: 36, borderRadius: 8, background: 'var(--bg-elevated)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: 'var(--text-muted)' }}>
                    <Package size={16} />
                  </div>
                  <div>
                    <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 2, maxWidth: 280, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                      {p.designation}
                    </p>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontSize: 11, fontFamily: 'monospace', color: 'var(--accent-light)', background: 'var(--accent-dim)', padding: '2px 4px', borderRadius: 4 }}>
                        {p.reference}
                      </span>
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>{p.sous_famille_nom ?? 'Non classé'}</span>
                    </div>
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <p style={{ fontSize: 14, fontWeight: 800, color: '#10b981', marginBottom: 2 }}>{formatCurrency(p.prix_remise)}</p>
                  <p style={{ fontSize: 11, color: 'var(--text-muted)', textDecoration: 'line-through' }}>{formatCurrency(p.tarif)}</p>
                </div>
              </div>
            ))}
          </div>
        </BentoCard>

      </div>
    </div>
  )
}
