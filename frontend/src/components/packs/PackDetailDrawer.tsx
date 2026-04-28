import { useEffect, useState } from 'react'
import { Calendar, Percent, Package } from 'lucide-react'
import { getPack } from '../../api/packs'
import type { Pack } from '../../types/pack'
import { formatCurrency } from '../../lib/utils'
import Drawer from '../ui/Drawer'
import Badge from '../ui/Badge'
import LoadingState from '../ui/LoadingState'
import ErrorState from '../ui/ErrorState'

interface PackDetailDrawerProps {
  packId: number | null
  isOpen: boolean
  onClose: () => void
}

export default function PackDetailDrawer({ packId, isOpen, onClose }: PackDetailDrawerProps) {
  const [pack, setPack] = useState<Pack | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (isOpen && packId) {
      setLoading(true)
      setError(null)
      getPack(packId).then(setPack).catch(e => setError(e.message)).finally(() => setLoading(false))
    } else {
      setPack(null)
    }
  }, [isOpen, packId])

  if (!isOpen) return null

  // Calculate totals
  let totalBefore = 0
  if (pack?.items) {
    pack.items.forEach(i => {
      const unitPrice = i.prix_remise || i.prix_vente || i.tarif || 0
      totalBefore += unitPrice * i.quantity
    })
  }
  const discountAmount = totalBefore * ((pack?.reduction || 0) / 100)
  const totalAfter = totalBefore - discountAmount

  const thStyle: React.CSSProperties = { textAlign: 'left', padding: '8px 12px', fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid var(--border)', background: 'var(--bg-surface-2)' }

  return (
    <Drawer isOpen={isOpen} onClose={onClose} title={pack ? pack.name : 'Détails du Pack'} width={720}>
      {loading ? <LoadingState message="Chargement des détails…" /> :
       error ? <ErrorState message={error} onRetry={() => {}} /> :
       pack ? (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20, paddingBottom: 24 }}>
          {/* Metadata Grid */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 12, background: 'var(--bg-surface)', padding: 14, borderRadius: 10, border: '1px solid var(--border)' }}>
            <div>
              <p style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600, marginBottom: 3 }}>Fournisseur</p>
              <p style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 600 }}>{pack.fournisseur_nom}</p>
            </div>
            <div>
              <p style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600, marginBottom: 3 }}>Réduction</p>
              <Badge variant="blue">-{pack.reduction}%</Badge>
            </div>
            <div>
              <p style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600, marginBottom: 3 }}>Statut</p>
              <div>{pack.active === 1 ? <Badge variant="green">Actif</Badge> : <Badge variant="default">Inactif</Badge>}</div>
            </div>
            {(pack.start_date || pack.end_date) && (
              <div style={{ gridColumn: '1 / -1' }}>
                <p style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600, marginBottom: 3 }}>Période</p>
                <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--text-secondary)' }}>
                  <Calendar size={12} /> {pack.start_date || '…'} › {pack.end_date || '…'}
                </div>
              </div>
            )}
            {pack.description && (
              <div style={{ gridColumn: '1 / -1' }}>
                <p style={{ fontSize: 10, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', fontWeight: 600, marginBottom: 3 }}>Description</p>
                <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.5 }}>{pack.description}</p>
              </div>
            )}
          </div>

          {/* Products Table */}
          <div>
            <h3 style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8, display: 'flex', alignItems: 'center', gap: 6 }}>
              <Package size={14} color="var(--accent-light)" /> Contenu du Pack ({pack.items?.length || 0} produits)
            </h3>
            <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 10, overflow: 'hidden' }}>
              <table style={{ width: '100%', borderCollapse: 'collapse' }}>
                <thead>
                  <tr>
                    <th style={{ ...thStyle, textAlign: 'left' }}>Référence</th>
                    <th style={{ ...thStyle, textAlign: 'left' }}>Désignation</th>
                    <th style={{ ...thStyle, textAlign: 'center' }}>Qté</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>P.U</th>
                    <th style={{ ...thStyle, textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {pack.items?.map(i => {
                    const unitPrice = i.prix_remise || i.prix_vente || i.tarif || 0
                    const lineTotal = unitPrice * i.quantity
                    return (
                      <tr key={i.id} style={{ borderBottom: '1px solid var(--border-subtle)' }}>
                        <td style={{ padding: '10px 12px' }}>
                          <span style={{ fontFamily: 'ui-monospace, monospace', fontSize: 12, fontWeight: 600, color: 'var(--accent-light)' }}>{i.reference || '—'}</span>
                        </td>
                        <td style={{ padding: '10px 12px', fontSize: 12, color: 'var(--text-secondary)', maxWidth: 250, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {i.designation}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'center', fontSize: 12, fontWeight: 600, color: 'var(--text-primary)' }}>
                          ×{i.quantity}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontSize: 12, fontFamily: 'ui-monospace, monospace', color: 'var(--text-secondary)' }}>
                          {formatCurrency(unitPrice)}
                        </td>
                        <td style={{ padding: '10px 12px', textAlign: 'right', fontSize: 12, fontFamily: 'ui-monospace, monospace', fontWeight: 600, color: 'var(--text-primary)' }}>
                          {formatCurrency(lineTotal)}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>

          {/* Pricing Summary */}
          <div style={{ background: 'linear-gradient(135deg, var(--bg-surface) 0%, rgba(59,130,246,0.05) 100%)', border: '1px solid var(--border-strong)', borderRadius: 10, padding: 16 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>Total avant remise</span>
              <span style={{ fontSize: 13, color: 'var(--text-secondary)', textDecoration: 'line-through' }}>{formatCurrency(totalBefore)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <span style={{ fontSize: 12, color: 'var(--accent-light)', display: 'flex', alignItems: 'center', gap: 4 }}>
                <Percent size={11} /> Réduction ({pack.reduction}%)
              </span>
              <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--accent)' }}>- {formatCurrency(discountAmount)}</span>
            </div>
            <div style={{ borderTop: '1px solid var(--border-strong)', paddingTop: 12, display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase' }}>Prix Final</span>
              <span style={{ fontSize: 22, fontWeight: 800, color: '#3b82f6' }}>{formatCurrency(totalAfter)}</span>
            </div>
          </div>
        </div>
       ) : null}
    </Drawer>
  )
}
