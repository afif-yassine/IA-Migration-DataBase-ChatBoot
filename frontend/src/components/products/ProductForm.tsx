import { useState } from 'react'
import type { Product } from '../../types/product'
import Button from '../ui/Button'
import { Package, Tag, Layers, Image as ImageIcon } from 'lucide-react'

export default function ProductForm({ product, onSave, onCancel }: { product?: Product | null; onSave: () => void; onCancel: () => void }) {
  const [tab, setTab] = useState<'info'|'pricing'|'media'>('info')

  const inputStyle = {
    width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)',
    borderRadius: 10, fontSize: 14, color: 'var(--text-primary)', padding: '10px 14px', outline: 'none',
    opacity: 0.8, cursor: 'not-allowed'
  }
  const labelStyle = { fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' as const, letterSpacing: '0.5px', marginBottom: 6, display: 'block' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Tabs */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 32, borderBottom: '1px solid var(--border)', paddingBottom: 16 }}>
        {[
          { id: 'info', label: 'Informations', icon: <Package size={14} /> },
          { id: 'pricing', label: 'Tarification', icon: <Tag size={14} /> },
          { id: 'media', label: 'Médias', icon: <ImageIcon size={14} /> }
        ].map(t => (
          <button
            key={t.id} onClick={() => setTab(t.id as any)}
            style={{
              display: 'flex', alignItems: 'center', gap: 8, padding: '8px 16px', borderRadius: 8, fontSize: 13, fontWeight: 600, border: 'none', cursor: 'pointer',
              background: tab === t.id ? 'var(--bg-active)' : 'transparent',
              color: tab === t.id ? 'var(--accent-light)' : 'var(--text-muted)'
            }}
          >
            {t.icon} {t.label}
          </button>
        ))}
      </div>

      {/* Form Content */}
      <div style={{ flex: 1 }}>
        {tab === 'info' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div><label style={labelStyle}>Désignation</label><input readOnly style={inputStyle} defaultValue={product?.designation} placeholder="Ex: Perceuse visseuse 18V" /></div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
              <div><label style={labelStyle}>Référence</label><input readOnly style={inputStyle} defaultValue={product?.reference} /></div>
              <div><label style={labelStyle}>EAN</label><input readOnly style={inputStyle} defaultValue={product?.ean || ''} /></div>
            </div>
            <div>
              <label style={labelStyle}>Catégorisation</label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 12, background: 'var(--bg-elevated)', padding: 16, borderRadius: 12, border: '1px solid var(--border)', opacity: 0.8 }}>
                <Layers size={18} style={{ color: 'var(--accent)' }} />
                <div style={{ flex: 1 }}>
                  <p style={{ fontSize: 13, color: 'var(--text-primary)', fontWeight: 600 }}>{product?.sous_famille_nom ?? 'Non classé'}</p>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>Modifier la sous-famille via l'arborescence</p>
                </div>
                <Button variant="secondary" size="xs" disabled>Changer</Button>
              </div>
            </div>
          </div>
        )}

        {tab === 'pricing' && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
              <div><label style={labelStyle}>Tarif de base (€)</label><input readOnly type="number" style={inputStyle} defaultValue={product?.tarif} /></div>
              <div><label style={labelStyle}>Remise (%)</label><input readOnly type="number" style={inputStyle} defaultValue={product?.reduction} /></div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 20 }}>
              <div><label style={labelStyle}>Minimum de commande</label><input readOnly type="number" style={inputStyle} defaultValue={product?.min_commande || ''} /></div>
              <div><label style={labelStyle}>Unité de quantité (UQ)</label><input readOnly style={inputStyle} defaultValue={product?.uq_prix} /></div>
            </div>
          </div>
        )}

        {tab === 'media' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 60, border: '2px dashed var(--border-strong)', borderRadius: 16, background: 'var(--bg-elevated)' }}>
            <ImageIcon size={40} style={{ color: 'var(--text-muted)', marginBottom: 16 }} />
            <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Glissez une image ici</p>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 24 }}>PNG, JPG jusqu'à 5MB</p>
            <Button variant="secondary">Parcourir</Button>
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 12, paddingTop: 24, borderTop: '1px solid var(--border)', marginTop: 'auto' }}>
        <p style={{ fontSize: 12, color: 'var(--warning)', margin: 'auto auto auto 0' }}>Mode lecture seule</p>
        <Button variant="ghost" onClick={onCancel}>Fermer</Button>
        <Button variant="primary" disabled onClick={onSave}>{product ? 'Édition (Bientôt)' : 'Ajout (Bientôt)'}</Button>
      </div>
    </div>
  )
}
