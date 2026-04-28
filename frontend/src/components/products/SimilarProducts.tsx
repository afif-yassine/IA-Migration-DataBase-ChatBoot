import { useEffect, useState } from 'react'
import { GitCompare, Loader2 } from 'lucide-react'
import { getSimilarProducts } from '../../api/products'
import type { SimilarProduct } from '../../types/product'
import Badge from '../ui/Badge'
import { formatCurrency } from '../../lib/utils'

const CONFIDENCE_CONFIG = {
  fort:   { variant: 'green'  as const, label: 'Fort' },
  moyen:  { variant: 'blue'   as const, label: 'Moyen' },
  faible: { variant: 'default' as const, label: 'Faible' },
}

export default function SimilarProducts({ productId }: { productId: number }) {
  const [items, setItems] = useState<SimilarProduct[]>([])
  const [loading, setLoading] = useState(true)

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
      <div style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)', fontSize: 13 }}>
        <GitCompare size={24} style={{ marginBottom: 8, opacity: 0.4 }} />
        <p>Aucun produit similaire trouvé chez d'autres fournisseurs.</p>
      </div>
    )
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <h4 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', display: 'flex', alignItems: 'center', gap: 6, marginBottom: 4 }}>
        <GitCompare size={16} color="var(--accent-light)" />
        Produits similaires ({items.length})
      </h4>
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
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
