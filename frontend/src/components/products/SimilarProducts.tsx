import { useEffect, useState } from 'react'
import { GitCompare, Loader2, Link2 } from 'lucide-react'
import { getSimilarProducts, linkProducts } from '../../api/products'
import type { SimilarProduct } from '../../types/product'
import Badge from '../ui/Badge'
import { formatCurrency } from '../../lib/utils'

const CONFIDENCE_CONFIG = {
  fort:   { variant: 'green'  as const, label: 'Fort' },
  moyen:  { variant: 'blue'   as const, label: 'Moyen' },
  faible: { variant: 'default' as const, label: 'Faible' },
}

export default function SimilarProducts({ productId, sourceProductId, onLinked }: { productId: number; sourceProductId?: number; onLinked?: () => void }) {
  const [items, setItems] = useState<SimilarProduct[]>([])
  const [loading, setLoading] = useState(true)
  const [linking, setLinking] = useState<number | null>(null)
  const [info, setInfo] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)

  useEffect(() => {
    if (!productId) return
    setLoading(true)
    getSimilarProducts(productId)
      .then(setItems)
      .catch(console.error)
      .finally(() => setLoading(false))
  }, [productId])

  if (loading) {
    return (
      <div style={{ padding: 24, display: 'flex', alignItems: 'center', gap: 8, color: 'var(--text-muted)', fontSize: 13 }}>
        <Loader2 size={16} className="spin" /> Recherche de produits similaires…
      </div>
    )
  }

  if (items.length === 0) {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{
          padding: '10px 12px', borderRadius: 8,
          background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.3)',
          display: 'flex', alignItems: 'center', gap: 10,
        }}>
          <GitCompare size={16} color="#fbbf24" />
          <div style={{ flex: 1, fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
            <strong style={{ color: '#fbbf24' }}>Suggestions automatiques.</strong> Aucune correspondance détectée par les heuristiques (EAN, référence, sous-famille).
          </div>
        </div>
        <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 12, border: '1px dashed var(--border)', borderRadius: 8 }}>
          Aucune suggestion. Vous pouvez quand même lier un produit manuellement depuis l'onglet « Produits liés ».
        </div>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      {/* ── Banner: explains "auto suggestions" semantics ── */}
      <div style={{
        padding: '10px 12px', borderRadius: 8,
        background: 'rgba(251,191,36,0.08)', border: '1px solid rgba(251,191,36,0.3)',
        display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4,
      }}>
        <GitCompare size={16} color="#fbbf24" />
        <div style={{ flex: 1, fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.4 }}>
          <strong style={{ color: '#fbbf24' }}>Suggestions automatiques.</strong> Détectées via EAN, référence, sous-famille et désignation. À confirmer manuellement avec « Lier » avant utilisation commerciale.
        </div>
      </div>

      <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <GitCompare size={16} color="#fbbf24" />
        Suggestions ({items.length})
      </h4>
      {err && <p style={{ fontSize: 11, color: 'var(--danger)', margin: 0 }}>{err}</p>}
      {info && <p style={{ fontSize: 11, color: '#10b981', margin: 0 }}>{info}</p>}
      <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
        <table style={{ width: '100%', borderCollapse: 'collapse' }}>
          <thead>
            <tr style={{ background: 'var(--bg-surface-2)' }}>
              <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Fournisseur</th>
              <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Référence</th>
              <th style={{ textAlign: 'left', padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Désignation</th>
              <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Prix</th>
              <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Remise</th>
              <th style={{ textAlign: 'center', padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>Confiance</th>
              {sourceProductId != null && (
                <th style={{ textAlign: 'right', padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px' }}></th>
              )}
            </tr>
          </thead>
          <tbody>
            {items.map(s => {
              const conf = CONFIDENCE_CONFIG[s.confidence]
              const price = s.prix_remise || s.prix_vente || s.tarif || 0
              return (
                <tr key={s.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                  <td style={{ padding: '8px 12px', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>{s.fournisseur_nom || '—'}</td>
                  <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'ui-monospace, monospace', color: 'var(--accent-light)' }}>{s.reference || '—'}</td>
                  <td style={{ padding: '8px 12px', fontSize: 12, color: 'var(--text-secondary)', maxWidth: 200, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.designation}</td>
                  <td style={{ padding: '8px 12px', fontSize: 12, fontFamily: 'ui-monospace, monospace', color: '#10b981', textAlign: 'right', fontWeight: 600 }}>{formatCurrency(price)}</td>
                  <td style={{ padding: '8px 12px', fontSize: 12, textAlign: 'right', color: '#fbbf24' }}>{s.reduction ? `-${s.reduction}%` : '—'}</td>
                  <td style={{ padding: '8px 12px', textAlign: 'center' }}>
                    <Badge variant={conf.variant}>{conf.label}</Badge>
                  </td>
                  {sourceProductId != null && (
                    <td style={{ padding: '8px 12px', textAlign: 'right' }}>
                      <button
                        disabled={linking === s.id}
                        onClick={async () => {
                          try {
                            setErr(null); setInfo(null); setLinking(s.id)
                            await linkProducts(sourceProductId, [s.id])
                            setInfo(`Produit lié: ${s.reference || s.designation}`)
                            setItems(prev => prev.filter(x => x.id !== s.id))
                            onLinked?.()
                          } catch (e: any) {
                            setErr(e.response?.data?.detail || e.message)
                          } finally { setLinking(null) }
                        }}
                        style={{
                          display: 'inline-flex', alignItems: 'center', gap: 4, padding: '4px 8px',
                          background: 'var(--accent)', border: 'none', color: '#fff',
                          borderRadius: 6, cursor: 'pointer', fontSize: 11, fontWeight: 600,
                        }}
                      >
                        <Link2 size={11} /> Lier
                      </button>
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
