import { useEffect, useState, useCallback } from 'react'
import { Link2, Link2Off, Search, Plus, Loader2, AlertCircle, CheckCircle } from 'lucide-react'
import { getLinkedProducts, getLinkCandidates, linkProducts, unlinkProduct } from '../../api/products'
import { getSuppliers } from '../../api/suppliers'
import type { LinkedProduct, LinkCandidate } from '../../types/product'
import type { Supplier } from '../../types/supplier'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import { formatCurrency } from '../../lib/utils'

const cellTh: React.CSSProperties = { textAlign: 'left', padding: '8px 10px', fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', background: 'var(--bg-surface-2)', borderBottom: '1px solid var(--border-strong)' }
const cellTd: React.CSSProperties = { padding: '8px 10px', fontSize: 12, borderBottom: '1px solid var(--border-subtle)', verticalAlign: 'middle', whiteSpace: 'nowrap' }
const inputStyle: React.CSSProperties = { background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 8, fontSize: 12, color: 'var(--text-primary)', padding: '6px 10px', outline: 'none' }

export default function LinkedProducts({ productId, onChanged }: { productId: number; onChanged?: () => void }) {
  const [linked, setLinked] = useState<LinkedProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [err, setErr] = useState<string | null>(null)
  const [info, setInfo] = useState<string | null>(null)

  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [search, setSearch] = useState('')
  const [supplierFilter, setSupplierFilter] = useState<number | ''>('')
  const [candidates, setCandidates] = useState<LinkCandidate[]>([])
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [searching, setSearching] = useState(false)

  const loadLinked = useCallback(async () => {
    try {
      setLoading(true); setErr(null)
      const data = await getLinkedProducts(productId)
      setLinked(data)
    } catch (e: any) { setErr(e.response?.data?.detail || e.message) }
    finally { setLoading(false) }
  }, [productId])

  useEffect(() => { loadLinked() }, [loadLinked])
  useEffect(() => { getSuppliers().then(setSuppliers).catch(console.error) }, [])

  // Debounced candidate search
  useEffect(() => {
    const timer = setTimeout(async () => {
      if (search.length < 2 && !supplierFilter) { setCandidates([]); return }
      try {
        setSearching(true)
        const data = await getLinkCandidates(productId, {
          search: search || undefined,
          fournisseur_id: supplierFilter || undefined,
        })
        setCandidates(data)
      } catch (e) { console.error(e) }
      finally { setSearching(false) }
    }, 300)
    return () => clearTimeout(timer)
  }, [productId, search, supplierFilter])

  const toggleSelect = (id: number) => {
    setSelected(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  const handleLink = async () => {
    if (selected.size === 0) return
    try {
      setErr(null); setInfo(null)
      // Client-side guard: no two candidates from same supplier
      const picked = candidates.filter(c => selected.has(c.id))
      const sups = new Set<number>()
      for (const p of picked) {
        if (p.fournisseur_id == null) continue
        if (sups.has(p.fournisseur_id)) {
          setErr('Impossible: deux produits sélectionnés viennent du même fournisseur.')
          return
        }
        sups.add(p.fournisseur_id)
      }
      const res = await linkProducts(productId, Array.from(selected))
      setInfo(`${res.linked_count} produit(s) lié(s) avec succès.`)
      setSelected(new Set())
      setSearch(''); setCandidates([])
      await loadLinked()
      onChanged?.()
    } catch (e: any) {
      setErr(e.response?.data?.detail || e.message)
    }
  }

  const handleUnlink = async (targetId: number) => {
    if (!confirm('Retirer ce produit du groupe de liaison ?')) return
    try {
      await unlinkProduct(productId, targetId)
      await loadLinked()
      onChanged?.()
    } catch (e: any) {
      setErr(e.response?.data?.detail || e.message)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* ── Banner: explains "manually confirmed" semantics ── */}
      <div style={{
        padding: '10px 12px', borderRadius: 8,
        background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.3)',
        display: 'flex', alignItems: 'center', gap: 10,
      }}>
        <Link2 size={16} color="#10b981" />
        <div style={{ flex: 1, fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
          <strong style={{ color: '#10b981' }}>Liaisons manuelles confirmées.</strong> Ces produits sont déclarés équivalents par vous, à travers différents fournisseurs. Utilisable pour la comparaison commerciale.
        </div>
      </div>

      {/* ── Linked products ── */}
      <section>
        <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <Link2 size={16} color="var(--accent-light)" />
          Produits liés ({linked.length})
        </h4>
        {loading ? (
          <div style={{ padding: 16, color: 'var(--text-muted)', fontSize: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
            <Loader2 size={14} className="spin" /> Chargement…
          </div>
        ) : linked.length === 0 ? (
          <div style={{ padding: 16, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12, border: '1px dashed var(--border)', borderRadius: 8 }}>
            Aucun produit lié pour le moment. Utilisez la recherche ci-dessous pour lier un produit équivalent d'un autre fournisseur.
          </div>
        ) : (
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <th style={cellTh}>Fournisseur</th>
                  <th style={cellTh}>Réf.</th>
                  <th style={cellTh}>Désignation</th>
                  <th style={cellTh}>EAN</th>
                  <th style={{ ...cellTh, textAlign: 'right' }}>Tarif</th>
                  <th style={{ ...cellTh, textAlign: 'right' }}>Net</th>
                  <th style={{ ...cellTh, textAlign: 'right' }}>Rem.</th>
                  <th style={cellTh}></th>
                </tr>
              </thead>
              <tbody>
                {linked.map(l => (
                  <tr key={l.id}>
                    <td style={{ ...cellTd, color: 'var(--text-primary)', fontWeight: 600 }}>{l.fournisseur_nom || '—'}</td>
                    <td style={{ ...cellTd, fontFamily: 'ui-monospace, monospace', color: 'var(--accent-light)' }}>{l.reference || '—'}</td>
                    <td style={{ ...cellTd, color: 'var(--text-secondary)', maxWidth: 220, overflow: 'hidden', textOverflow: 'ellipsis' }}>{l.designation}</td>
                    <td style={{ ...cellTd, fontFamily: 'ui-monospace, monospace', color: 'var(--text-muted)' }}>{l.ean || '—'}</td>
                    <td style={{ ...cellTd, textAlign: 'right', fontFamily: 'ui-monospace, monospace' }}>{l.tarif ? formatCurrency(l.tarif) : '—'}</td>
                    <td style={{ ...cellTd, textAlign: 'right', fontFamily: 'ui-monospace, monospace', color: '#10b981', fontWeight: 600 }}>{l.prix_remise ? formatCurrency(l.prix_remise) : '—'}</td>
                    <td style={{ ...cellTd, textAlign: 'right', color: '#fbbf24' }}>{l.reduction ? `${l.reduction}%` : '—'}</td>
                    <td style={cellTd}>
                      <button onClick={() => handleUnlink(l.id)} title="Délier"
                        style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: 4, display: 'flex', alignItems: 'center' }}>
                        <Link2Off size={14} />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* ── Add candidates ── */}
      <section>
        <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8 }}>
          <Plus size={16} color="var(--accent-light)" />
          Lier un produit équivalent
        </h4>
        <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
          <div style={{ position: 'relative', flex: 2 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Référence, désignation, EAN…"
              style={{ ...inputStyle, width: '100%', paddingLeft: 30 }} />
          </div>
          <select value={supplierFilter} onChange={e => setSupplierFilter(e.target.value ? Number(e.target.value) : '')}
            style={{ ...inputStyle, flex: 1 }}>
            <option value="">Tout fournisseur (autres)</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
          </select>
        </div>

        {err && <p style={{ fontSize: 12, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 8 }}><AlertCircle size={14} /> {err}</p>}
        {info && <p style={{ fontSize: 12, color: '#10b981', display: 'flex', alignItems: 'center', gap: 4, marginBottom: 8 }}><CheckCircle size={14} /> {info}</p>}

        {searching ? (
          <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12, display: 'flex', alignItems: 'center', gap: 6 }}>
            <Loader2 size={14} className="spin" /> Recherche…
          </div>
        ) : candidates.length === 0 ? (
          <div style={{ padding: 12, color: 'var(--text-muted)', fontSize: 12, fontStyle: 'italic' }}>
            {search.length < 2 && !supplierFilter
              ? 'Tapez au moins 2 caractères ou choisissez un fournisseur pour rechercher.'
              : 'Aucun candidat. Note: un produit ne peut être lié qu\'à des produits d\'autres fournisseurs.'}
          </div>
        ) : (
          <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 10, maxHeight: 280, overflowY: 'auto' }}>
            {candidates.map(c => (
              <label key={c.id} style={{
                display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px', cursor: 'pointer',
                borderBottom: '1px solid var(--border-subtle)',
                background: selected.has(c.id) ? 'rgba(59,130,246,0.08)' : 'transparent',
              }}>
                <input type="checkbox" checked={selected.has(c.id)} onChange={() => toggleSelect(c.id)} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {c.designation}
                  </div>
                  <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', gap: 8 }}>
                    <span style={{ fontFamily: 'ui-monospace, monospace', color: 'var(--accent-light)' }}>{c.reference}</span>
                    <span>•</span>
                    <span>{c.fournisseur_nom}</span>
                    {c.ean && <><span>•</span><span style={{ fontFamily: 'ui-monospace, monospace' }}>EAN {c.ean}</span></>}
                    {c.alias_group_id && <Badge variant="blue">déjà groupé</Badge>}
                  </div>
                </div>
                <div style={{ fontSize: 12, fontFamily: 'ui-monospace, monospace', color: '#10b981', fontWeight: 600 }}>
                  {c.prix_remise ? formatCurrency(c.prix_remise) : c.tarif ? formatCurrency(c.tarif) : '—'}
                </div>
              </label>
            ))}
          </div>
        )}

        {selected.size > 0 && (
          <div style={{ marginTop: 12, display: 'flex', justifyContent: 'flex-end' }}>
            <Button variant="primary" icon={<Link2 size={14} />} onClick={handleLink}>
              Lier les produits sélectionnés ({selected.size})
            </Button>
          </div>
        )}
      </section>
    </div>
  )
}
