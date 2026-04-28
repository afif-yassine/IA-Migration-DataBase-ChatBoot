import { useEffect, useState } from 'react'
import { ChevronRight, ChevronDown, Package, FolderOpen, Database } from 'lucide-react'
import { getCategoryTree } from '../api/categories'
import type { Univers, Famille, SousFamille } from '../types/category'
import { Card } from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'

/* ─── Sub-family row ─────────────────────────────────────────────── */
function SFRow({ sf }: { sf: SousFamille }) {
  return (
    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '7px 12px', borderRadius: 7, cursor: 'default', transition: 'background var(--transition-fast)' }}
      onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-hover)' }}
      onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--border-strong)', flexShrink: 0 }} />
        <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{sf.nom}</span>
      </div>
      <Badge variant="default"><Package size={10} />{sf.nb_produits}</Badge>
    </div>
  )
}

/* ─── Famille row ────────────────────────────────────────────────── */
function FamilleRow({ famille }: { famille: Famille }) {
  const [open, setOpen] = useState(false)
  return (
    <div>
      <div
        onClick={() => setOpen(!open)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: 8, cursor: 'pointer', transition: 'background var(--transition-fast)' }}
        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-elevated)' }}
        onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <span style={{ color: 'var(--text-muted)', display: 'flex' }}>
            {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
          </span>
          <FolderOpen size={13} style={{ color: 'var(--text-muted)' }} />
          <span style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>{famille.nom}</span>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <Badge variant="cyan">{famille.nb_sous_familles} SF</Badge>
          <Badge variant="blue"><Package size={9} />{famille.nb_produits}</Badge>
        </div>
      </div>
      {open && (
        <div style={{ marginLeft: 22, marginTop: 2, display: 'flex', flexDirection: 'column' }}>
          {famille.sous_familles.map((sf) => <SFRow key={sf.id} sf={sf} />)}
        </div>
      )}
    </div>
  )
}

/* ─── Univers card ───────────────────────────────────────────────── */
function UniversCard({ univers }: { univers: Univers }) {
  const [open, setOpen] = useState(false)
  return (
    <Card padded={false}>
      <div
        onClick={() => setOpen(!open)}
        style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', cursor: 'pointer', borderRadius: open ? '12px 12px 0 0' : 12, transition: 'background var(--transition-fast)' }}
        onMouseEnter={(e) => { e.currentTarget.style.background = 'var(--bg-elevated)' }}
        onMouseLeave={(e) => { e.currentTarget.style.background = 'transparent' }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span style={{ fontSize: 22, lineHeight: 1 }}>{univers.icone}</span>
          <div>
            <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 2 }}>{univers.nom}</p>
            <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{univers.familles.length} famille{univers.familles.length !== 1 ? 's' : ''}</p>
          </div>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Badge variant="blue"><Package size={10} />{univers.nb_produits} produits</Badge>
          <span style={{ color: 'var(--text-muted)', display: 'flex' }}>
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </span>
        </div>
      </div>

      {open && (
        <div style={{ padding: '8px 12px 12px', borderTop: '1px solid var(--border)', display: 'flex', flexDirection: 'column', gap: 1 }}>
          {univers.familles.map((f) => <FamilleRow key={f.id} famille={f} />)}
        </div>
      )}
    </Card>
  )
}

/* ─── Page ─────────────────────────────────────────────────────── */
export default function Categories() {
  const [tree, setTree] = useState<Univers[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = async () => {
    try { setLoading(true); setError(null); setTree(await getCategoryTree()) }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  const totalProducts = tree.reduce((s, u) => s + u.nb_produits, 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 900 }}>
      {/* Page header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.03em', lineHeight: 1.2, marginBottom: 4 }}>Catégories</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {tree.length} univers — {totalProducts.toLocaleString('fr-FR')} produits au total
          </p>
        </div>
        <Badge variant="blue"><Database size={11} />Univers → Familles → Sous-familles</Badge>
      </div>

      {loading ? <LoadingState message="Chargement de l'arborescence…" /> :
       error   ? <ErrorState message={error} onRetry={load} /> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {tree.map((u) => <UniversCard key={u.id} univers={u} />)}
        </div>
      )}
    </div>
  )
}
