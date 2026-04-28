import { useState, useEffect } from 'react'
import type { Product } from '../../types/product'
import type { Supplier } from '../../types/supplier'
import type { Univers, Famille, SousFamille } from '../../types/category'
import { getSuppliers } from '../../api/suppliers'
import { getCategoryTree } from '../../api/categories'
import { createProduct, updateProduct, getProductImageUrl } from '../../api/products'
import Button from '../ui/Button'
import { Package, Tag, Image as ImageIcon, CheckCircle, AlertCircle } from 'lucide-react'
import { formatCurrency } from '../../lib/utils'

export default function ProductForm({ product, onSave, onCancel }: { product?: Product | null; onSave: () => void; onCancel: () => void }) {
  const [tab, setTab] = useState<'info'|'pricing'|'media'>('info')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)

  // Form State
  const [form, setForm] = useState<any>({
    reference: product?.reference ?? '',
    designation: product?.designation ?? '',
    ean: product?.ean ?? '',
    conditionnement: product?.conditionnement ?? '',
    fournisseur_id: product?.fournisseur_id ?? undefined,
    sous_famille_id: product?.sous_famille_id ?? undefined,
    tarif: product?.tarif ?? 0,
    reduction: product?.reduction ?? 75.0,
    min_commande: product?.min_commande ?? 1,
    unite_prix: product?.unite_prix ?? 1,
    uq_prix: product?.uq_prix ?? 'PCE',
    notes: product?.notes ?? ''
  })

  const [imageFile, setImageFile] = useState<File | null>(null)
  const [imagePreview, setImagePreview] = useState<string | null>(product?.has_image ? getProductImageUrl(product.id) : null)

  // External Data State
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [tree, setTree] = useState<Univers[]>([])

  // Cascading Category State
  const [selUnivers, setSelUnivers] = useState<number | ''>('')
  const [selFamille, setSelFamille] = useState<number | ''>('')

  useEffect(() => {
    getSuppliers().then(setSuppliers).catch(console.error)
    getCategoryTree().then(t => {
      setTree(t)
      // Pre-fill categories if we are editing and have a sous_famille
      if (product?.sous_famille_id) {
        for (const u of t) {
          for (const f of u.familles) {
            if (f.sous_familles.some(sf => sf.id === product.sous_famille_id)) {
              setSelUnivers(u.id)
              setSelFamille(f.id)
              return
            }
          }
        }
      }
    }).catch(console.error)
  }, [product])

  const computedRemise = (form.tarif || 0) * (1 - (form.reduction || 0) / 100)

  const handleImageChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files && e.target.files[0]) {
      const file = e.target.files[0]
      setImageFile(file)
      setImagePreview(URL.createObjectURL(file))
    }
  }

  const handleSubmit = async () => {
    if (!form.reference || !form.designation || !form.fournisseur_id) {
      setError("Les champs Référence, Désignation et Fournisseur sont obligatoires.")
      return
    }
    try {
      setLoading(true)
      setError(null)
      
      const payload = {
        ...form,
        tarif: Number(form.tarif) || 0,
        reduction: Number(form.reduction) || 0,
        min_commande: Number(form.min_commande) || 1,
        unite_prix: Number(form.unite_prix) || 1
      }

      if (product) {
        await updateProduct(product.id, payload, imageFile || undefined)
      } else {
        await createProduct(payload, imageFile || undefined)
      }
      
      setSuccess(true)
      setTimeout(() => {
        onSave()
      }, 1000)
    } catch (err: any) {
      setError(err.message)
    } finally {
      setLoading(false)
    }
  }

  const inputStyle = {
    width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)',
    borderRadius: 8, fontSize: 13, color: 'var(--text-primary)', padding: '10px 14px', outline: 'none', transition: 'border-color 0.2s'
  }
  const labelStyle = { fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' as const, letterSpacing: '0.05em', marginBottom: 6, display: 'block' }

  const familles = tree.find(u => u.id === selUnivers)?.familles || []
  const sousFamilles = familles.find(f => f.id === selFamille)?.sous_familles || []

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* Tabs */}
      <div style={{ display: 'flex', gap: 12, marginBottom: 24, borderBottom: '1px solid var(--border)', paddingBottom: 16 }}>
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
      <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 20 }}>
        {tab === 'info' && (
          <>
            <div><label style={labelStyle}>Désignation *</label><input style={inputStyle} value={form.designation} onChange={e => setForm({...form, designation: e.target.value})} placeholder="Ex: Perceuse visseuse 18V" /></div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div><label style={labelStyle}>Référence *</label><input style={inputStyle} value={form.reference} onChange={e => setForm({...form, reference: e.target.value})} /></div>
              <div><label style={labelStyle}>EAN</label><input style={inputStyle} value={form.ean || ''} onChange={e => setForm({...form, ean: e.target.value})} /></div>
            </div>
            
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div>
                <label style={labelStyle}>Fournisseur *</label>
                <select style={inputStyle} value={form.fournisseur_id || ''} onChange={e => setForm({...form, fournisseur_id: Number(e.target.value) || undefined})}>
                  <option value="">Sélectionner...</option>
                  {suppliers.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
                </select>
              </div>
              <div><label style={labelStyle}>Conditionnement</label><input style={inputStyle} value={form.conditionnement || ''} onChange={e => setForm({...form, conditionnement: e.target.value})} placeholder="Ex: Boite de 100" /></div>
            </div>

            <div style={{ padding: 16, background: 'var(--bg-elevated)', borderRadius: 12, border: '1px solid var(--border)' }}>
              <label style={labelStyle}>Catégorisation (Optionnel)</label>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, marginTop: 12 }}>
                <select style={inputStyle} value={selUnivers} onChange={e => { setSelUnivers(Number(e.target.value)); setSelFamille(''); setForm({...form, sous_famille_id: undefined}) }}>
                  <option value="">Univers</option>
                  {tree.map(u => <option key={u.id} value={u.id}>{u.nom}</option>)}
                </select>
                <select style={inputStyle} value={selFamille} onChange={e => { setSelFamille(Number(e.target.value)); setForm({...form, sous_famille_id: undefined}) }} disabled={!selUnivers}>
                  <option value="">Famille</option>
                  {familles.map((f: Famille) => <option key={f.id} value={f.id}>{f.nom}</option>)}
                </select>
                <select style={inputStyle} value={form.sous_famille_id || ''} onChange={e => setForm({...form, sous_famille_id: Number(e.target.value) || undefined})} disabled={!selFamille}>
                  <option value="">Sous-famille</option>
                  {sousFamilles.map((sf: SousFamille) => <option key={sf.id} value={sf.id}>{sf.nom}</option>)}
                </select>
              </div>
            </div>

            <div><label style={labelStyle}>Notes internes</label><textarea style={{...inputStyle, resize: 'vertical', minHeight: 80}} value={form.notes || ''} onChange={e => setForm({...form, notes: e.target.value})} /></div>
          </>
        )}

        {tab === 'pricing' && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
              <div><label style={labelStyle}>Tarif de base HT (€)</label><input type="number" step="0.01" style={inputStyle} value={form.tarif ?? ''} onChange={e => setForm({...form, tarif: e.target.value})} /></div>
              <div><label style={labelStyle}>Remise fournisseur (%)</label><input type="number" step="0.01" style={inputStyle} value={form.reduction ?? ''} onChange={e => setForm({...form, reduction: e.target.value})} /></div>
            </div>

            <div style={{ padding: 16, background: 'linear-gradient(135deg, var(--bg-surface-2) 0%, rgba(16,185,129,0.1) 100%)', borderRadius: 12, border: '1px solid var(--border-strong)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
              <div>
                <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Prix Net Estimé</p>
                <p style={{ fontSize: 24, fontWeight: 800, color: '#10b981' }}>{formatCurrency(computedRemise)}</p>
              </div>
              <Tag size={32} style={{ color: '#10b981', opacity: 0.5 }} />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginTop: 12 }}>
              <div><label style={labelStyle}>Unité de Prix</label><input type="number" style={inputStyle} value={form.unite_prix ?? ''} onChange={e => setForm({...form, unite_prix: e.target.value})} title="Prix pour X unités (ex: prix pour 100)" /></div>
              <div><label style={labelStyle}>UQ Prix</label><input style={inputStyle} value={form.uq_prix ?? ''} onChange={e => setForm({...form, uq_prix: e.target.value})} placeholder="PCE, M, BTE..." /></div>
              <div><label style={labelStyle}>Min Commande</label><input type="number" style={inputStyle} value={form.min_commande ?? ''} onChange={e => setForm({...form, min_commande: e.target.value})} /></div>
            </div>
          </>
        )}

        {tab === 'media' && (
          <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
            {imagePreview ? (
              <div style={{ position: 'relative', width: 200, height: 200, borderRadius: 12, border: '1px solid var(--border)', overflow: 'hidden', background: '#fff' }}>
                <img src={imagePreview} alt="Aperçu" style={{ width: '100%', height: '100%', objectFit: 'contain' }} />
                <button onClick={() => { setImageFile(null); setImagePreview(null) }} style={{ position: 'absolute', top: 8, right: 8, background: 'rgba(0,0,0,0.5)', color: '#fff', border: 'none', borderRadius: '50%', width: 24, height: 24, cursor: 'pointer' }}>×</button>
              </div>
            ) : (
              <div style={{ width: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center', padding: 60, border: '2px dashed var(--border-strong)', borderRadius: 16, background: 'var(--bg-elevated)', position: 'relative' }}>
                <ImageIcon size={40} style={{ color: 'var(--text-muted)', marginBottom: 16 }} />
                <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>Glissez une image ici</p>
                <p style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 24 }}>PNG, JPG jusqu'à 5MB</p>
                <Button variant="secondary" onClick={() => document.getElementById('file-upload')?.click()}>Parcourir</Button>
                <input id="file-upload" type="file" accept="image/*" onChange={handleImageChange} style={{ display: 'none' }} />
              </div>
            )}
          </div>
        )}
      </div>

      {/* Footer Actions */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', paddingTop: 24, borderTop: '1px solid var(--border)', marginTop: 'auto' }}>
        <div style={{ flex: 1 }}>
          {error && <p style={{ fontSize: 12, color: 'var(--danger)', display: 'flex', alignItems: 'center', gap: 4 }}><AlertCircle size={14}/> {error}</p>}
          {success && <p style={{ fontSize: 12, color: 'var(--success)', display: 'flex', alignItems: 'center', gap: 4 }}><CheckCircle size={14}/> Produit enregistré avec succès !</p>}
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Button variant="ghost" onClick={onCancel} disabled={loading || success}>Annuler</Button>
          <Button variant="primary" onClick={handleSubmit} loading={loading} disabled={success || !form.reference || !form.designation || !form.fournisseur_id}>
            {product ? 'Enregistrer les modifications' : 'Créer le produit'}
          </Button>
        </div>
      </div>
    </div>
  )
}
