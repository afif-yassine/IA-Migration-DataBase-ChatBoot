import { useState, useEffect, useMemo } from 'react'
import type { Pack, PackCreate, PackItem } from '../../types/pack'
import type { Supplier } from '../../types/supplier'
import type { Product } from '../../types/product'
import { getSuppliers } from '../../api/suppliers'
import { getProducts } from '../../api/products'
import { createPack, updatePack } from '../../api/packs'
import Button from '../ui/Button'
import { Percent, Trash2, AlertCircle, CheckCircle } from 'lucide-react'
import { formatCurrency } from '../../lib/utils'

export default function PackForm({ pack, onSave, onCancel }: { pack?: Pack | null; onSave: () => void; onCancel: () => void }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  const [name, setName] = useState(pack?.name ?? '')
  const [description, setDescription] = useState(pack?.description ?? '')
  const [reduction, setReduction] = useState<number | ''>(pack?.reduction ?? '')
  const [fournisseurId, setFournisseurId] = useState<number | ''>(pack?.fournisseur_id ?? '')
  const [startDate, setStartDate] = useState(pack?.start_date ?? '')
  const [endDate, setEndDate] = useState(pack?.end_date ?? '')
  const [active, setActive] = useState<boolean>(pack ? pack.active === 1 : true)
  
  const [items, setItems] = useState<PackItem[]>(pack?.items ?? [])
  
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [availableProducts, setAvailableProducts] = useState<Product[]>([])

  useEffect(() => {
    getSuppliers().then(setSuppliers).catch(console.error)
  }, [])

  useEffect(() => {
    if (fournisseurId) {
      getProducts({ fournisseur_id: fournisseurId, per_page: 1000 }).then(res => {
        setAvailableProducts(res.produits)
      }).catch(console.error)
    } else {
      setAvailableProducts([])
    }
  }, [fournisseurId])

  const handleAddItem = (productId: number) => {
    if (!productId) return
    const prod = availableProducts.find(p => p.id === productId)
    if (!prod) return
    if (items.some(i => i.produit_id === productId)) return // already added
    
    setItems([...items, {
      produit_id: prod.id,
      quantity: 1,
      reference: prod.reference,
      designation: prod.designation,
      tarif: prod.tarif,
      prix_vente: prod.prix_vente,
      prix_remise: prod.prix_remise
    }])
  }

  const handleRemoveItem = (productId: number) => {
    setItems(items.filter(i => i.produit_id !== productId))
  }

  const handleQuantityChange = (productId: number, qty: number) => {
    setItems(items.map(i => i.produit_id === productId ? { ...i, quantity: qty } : i))
  }

  // Price Calculation Logic
  const calc = useMemo(() => {
    let totalBefore = 0
    items.forEach(i => {
      const unitPrice = i.prix_remise || i.prix_vente || i.tarif || 0
      totalBefore += unitPrice * i.quantity
    })
    const r = Number(reduction) || 0
    const discountAmount = totalBefore * (r / 100)
    const totalAfter = totalBefore - discountAmount
    return { totalBefore, discountAmount, totalAfter }
  }, [items, reduction])

  const handleSubmit = async () => {
    if (!name || !fournisseurId || items.length === 0) {
      setError("Le nom, le fournisseur et au moins un produit sont requis.")
      return
    }
    const r = Number(reduction) || 0
    if (r < 0 || r > 100) {
      setError("La réduction doit être comprise entre 0 et 100.")
      return
    }
    if (items.some(i => i.quantity < 1)) {
      setError("La quantité de chaque produit doit être d'au moins 1.")
      return
    }
    try {
      setLoading(true)
      setError(null)
      const payload: PackCreate = {
        fournisseur_id: Number(fournisseurId),
        name,
        description,
        reduction: Number(reduction) || 0,
        active: active ? 1 : 0,
        start_date: startDate || null,
        end_date: endDate || null,
        items: items.map(i => ({ produit_id: i.produit_id, quantity: i.quantity }))
      }
      if (pack) {
        await updatePack(pack.id, payload)
      } else {
        await createPack(payload)
      }
      setSuccess(true)
      setTimeout(onSave, 1000)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const inputStyle = { width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 13, color: 'var(--text-primary)', padding: '10px 14px', outline: 'none' }
  const labelStyle = { fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' as const, letterSpacing: '0.05em', marginBottom: 6, display: 'block' }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', gap: 20 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div><label style={labelStyle}>Nom du Pack *</label><input style={inputStyle} value={name} onChange={e => setName(e.target.value)} placeholder="Ex: Pack Chantier Hiver" /></div>
        <div>
          <label style={labelStyle}>Fournisseur *</label>
          <select style={inputStyle} value={fournisseurId} onChange={e => { setFournisseurId(Number(e.target.value)); setItems([]) }} disabled={!!pack}>
            <option value="">Sélectionner un fournisseur</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
          </select>
        </div>
      </div>
      
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div><label style={labelStyle}>Description</label><textarea style={{...inputStyle, resize: 'vertical', minHeight: 60}} value={description} onChange={e => setDescription(e.target.value)} /></div>
        <div>
          <label style={labelStyle}>Statut</label>
          <div style={{ display: 'flex', gap: 12, marginTop: 8 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input type="radio" checked={active} onChange={() => setActive(true)} /> Actif
            </label>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, cursor: 'pointer', fontSize: 13 }}>
              <input type="radio" checked={!active} onChange={() => setActive(false)} /> Inactif
            </label>
          </div>
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
        <div><label style={labelStyle}>Date de début (Optionnel)</label><input type="date" style={inputStyle} value={startDate} onChange={e => setStartDate(e.target.value)} /></div>
        <div><label style={labelStyle}>Date de fin (Optionnel)</label><input type="date" style={inputStyle} value={endDate} onChange={e => setEndDate(e.target.value)} /></div>
      </div>

      {/* Product Selection */}
      <div style={{ border: '1px solid var(--border)', borderRadius: 12, padding: 16, background: 'var(--bg-surface)' }}>
        <label style={labelStyle}>Ajouter un produit au pack</label>
        <div style={{ display: 'flex', gap: 12 }}>
          <select style={{ ...inputStyle, flex: 1 }} disabled={!fournisseurId} onChange={e => handleAddItem(Number(e.target.value))} value="">
            <option value="">{fournisseurId ? "Sélectionner un produit à ajouter..." : "Veuillez d'abord sélectionner un fournisseur"}</option>
            {availableProducts.filter(p => !items.some(i => i.produit_id === p.id)).map(p => (
              <option key={p.id} value={p.id}>{p.reference} - {p.designation}</option>
            ))}
          </select>
        </div>
        
        {/* Items List */}
        <div style={{ marginTop: 16, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {items.map(item => {
            const unitPrice = item.prix_remise || item.prix_vente || item.tarif || 0
            return (
              <div key={item.produit_id} style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-elevated)', padding: '10px 14px', borderRadius: 8, border: '1px solid var(--border-subtle)' }}>
                <div>
                  <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{item.reference}</p>
                  <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.designation} — {formatCurrency(unitPrice)}/unité</p>
                </div>
                <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                  <input type="number" min="1" value={item.quantity} onChange={e => handleQuantityChange(item.produit_id, parseInt(e.target.value) || 1)} style={{ ...inputStyle, width: 60, padding: '6px 10px' }} />
                  <button onClick={() => handleRemoveItem(item.produit_id)} style={{ background: 'none', border: 'none', color: 'var(--danger)', cursor: 'pointer' }}><Trash2 size={16} /></button>
                </div>
              </div>
            )
          })}
          {items.length === 0 && <p style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', padding: '20px 0' }}>Aucun produit dans ce pack</p>}
        </div>
      </div>

      {/* Pricing Summary */}
      <div style={{ display: 'flex', gap: 20 }}>
        <div style={{ flex: 1 }}>
          <label style={labelStyle}>Réduction Globale (%)</label>
          <div style={{ position: 'relative' }}>
            <Percent size={14} style={{ position: 'absolute', left: 14, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input type="number" step="0.1" style={{...inputStyle, paddingLeft: 38}} value={reduction} onChange={e => setReduction(e.target.value === '' ? '' : parseFloat(e.target.value))} placeholder="0.0" />
          </div>
        </div>
        
        <div style={{ flex: 2, background: 'linear-gradient(135deg, var(--bg-surface-2) 0%, rgba(59,130,246,0.1) 100%)', borderRadius: 12, border: '1px solid var(--border-strong)', padding: 16, display: 'flex', justifyContent: 'space-between' }}>
          <div>
            <p style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Total avant remise</p>
            <p style={{ fontSize: 14, color: 'var(--text-secondary)', textDecoration: 'line-through' }}>{formatCurrency(calc.totalBefore)}</p>
            <p style={{ fontSize: 11, color: 'var(--accent)', marginTop: 4 }}>Économie: {formatCurrency(calc.discountAmount)}</p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <p style={{ fontSize: 11, color: 'var(--text-muted)', textTransform: 'uppercase', fontWeight: 600 }}>Prix du Pack</p>
            <p style={{ fontSize: 24, fontWeight: 800, color: '#3b82f6' }}>{formatCurrency(calc.totalAfter)}</p>
          </div>
        </div>
      </div>

      {/* Footer */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 20, borderTop: '1px solid var(--border)', marginTop: 'auto' }}>
        <div style={{ flex: 1 }}>
          {error && <p style={{ fontSize: 12, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 4 }}><AlertCircle size={14}/> {error}</p>}
          {success && <p style={{ fontSize: 12, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 4 }}><CheckCircle size={14}/> Pack enregistré !</p>}
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Button variant="ghost" onClick={onCancel} disabled={loading || success}>Annuler</Button>
          <Button variant="primary" onClick={handleSubmit} loading={loading} disabled={success || items.length === 0 || !fournisseurId || !name}>
            {pack ? 'Modifier le pack' : 'Créer le pack'}
          </Button>
        </div>
      </div>
    </div>
  )
}
