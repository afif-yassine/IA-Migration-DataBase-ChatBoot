import { useState, useEffect } from 'react'
import type { Product, LinkCandidate } from '../../types/product'
import type { Supplier } from '../../types/supplier'
import type { Univers, Famille, SousFamille } from '../../types/category'
import { getSuppliers } from '../../api/suppliers'
import { getCategoryTree } from '../../api/categories'
import { createProduct, updateProduct, getProductImageUrl, getProducts } from '../../api/products'
import Button from '../ui/Button'
import { Package, Tag, Image as ImageIcon, CheckCircle, AlertCircle, Link2, Search, X } from 'lucide-react'
import { formatCurrency } from '../../lib/utils'

const UQ_OPTIONS = ['PCE', 'ML', 'M', 'KG', 'L', 'M2', 'M3', 'BOITE', 'CARTON', 'PAIRE', 'LOT', 'UNITE', 'AUTRE']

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
    prix_vente: product?.prix_vente ?? 0,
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

  // Link-at-create state (only used on create; edit uses the Liés tab)
  const isCreate = !product
  const [linkSearch, setLinkSearch] = useState('')
  const [linkResults, setLinkResults] = useState<LinkCandidate[]>([])
  const [linkPicked, setLinkPicked] = useState<LinkCandidate | null>(null)
  const [linkSearching, setLinkSearching] = useState(false)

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

  // Reset picked link when supplier changes (must always be a different supplier)
  useEffect(() => {
    if (linkPicked && form.fournisseur_id && linkPicked.fournisseur_id === form.fournisseur_id) {
      setLinkPicked(null)
    }
  }, [form.fournisseur_id, linkPicked])

  // Debounced search for candidate products from OTHER suppliers
  useEffect(() => {
    if (!isCreate) return
    if (!form.fournisseur_id) { setLinkResults([]); return }
    if (linkSearch.length < 2) { setLinkResults([]); return }
    const timer = setTimeout(async () => {
      try {
        setLinkSearching(true)
        const res = await getProducts({ search: linkSearch, per_page: 15 })
        const filtered = res.produits
          .filter(p => p.fournisseur_id && p.fournisseur_id !== form.fournisseur_id)
          .map(p => ({
            id: p.id, reference: p.reference, designation: p.designation,
            tarif: p.tarif, prix_vente: p.prix_vente, prix_remise: p.prix_remise,
            reduction: p.reduction, ean: p.ean ?? null, conditionnement: p.conditionnement ?? null,
            fournisseur_id: p.fournisseur_id, fournisseur_nom: p.fournisseur_nom,
            alias_group_id: p.alias_group_id,
          }) as LinkCandidate)
        setLinkResults(filtered)
      } catch (e) { console.error(e) }
      finally { setLinkSearching(false) }
    }, 300)
    return () => clearTimeout(timer)
  }, [linkSearch, form.fournisseur_id, isCreate])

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
      
      const payload: any = {
        ...form,
        tarif: Number(form.tarif) || 0,
        prix_vente: Number(form.prix_vente) || 0,
        reduction: Number(form.reduction) || 0,
        min_commande: Number(form.min_commande) || 1,
        unite_prix: Number(form.unite_prix) || 1
      }
      if (isCreate && linkPicked && linkPicked.fournisseur_id !== form.fournisseur_id) {
        payload.alias_of = linkPicked.id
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

            {isCreate && (
              <div style={{ padding: 14, background: 'var(--bg-elevated)', borderRadius: 12, border: '1px solid var(--border)' }}>
                <label style={{ ...labelStyle, display: 'flex', alignItems: 'center', gap: 6, marginBottom: 10 }}>
                  <Link2 size={12} /> Lier à un produit existant (optionnel)
                </label>
                {!form.fournisseur_id ? (
                  <p style={{ fontSize: 11, color: 'var(--text-muted)', fontStyle: 'italic', margin: 0 }}>
                    Sélectionnez d'abord un fournisseur. Vous pourrez ensuite lier ce nouveau produit à un équivalent d'un <strong>autre fournisseur</strong>.
                  </p>
                ) : linkPicked ? (
                  <div style={{
                    display: 'flex', alignItems: 'center', gap: 10, padding: '8px 12px',
                    background: 'rgba(16,185,129,0.08)', border: '1px solid rgba(16,185,129,0.3)', borderRadius: 8,
                  }}>
                    <Link2 size={14} color="#10b981" />
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-primary)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {linkPicked.designation}
                      </div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        <span style={{ fontFamily: 'ui-monospace, monospace', color: 'var(--accent-light)' }}>{linkPicked.reference}</span>
                        {' · '}{linkPicked.fournisseur_nom}
                      </div>
                    </div>
                    <button type="button" onClick={() => setLinkPicked(null)}
                      style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>
                      <X size={14} />
                    </button>
                  </div>
                ) : (
                  <>
                    <div style={{ position: 'relative' }}>
                      <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
                      <input value={linkSearch} onChange={e => setLinkSearch(e.target.value)}
                        placeholder="Référence, désignation, EAN…"
                        style={{ ...inputStyle, paddingLeft: 32 }} />
                    </div>
                    {linkSearching && <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6 }}>Recherche…</p>}
                    {!linkSearching && linkSearch.length >= 2 && linkResults.length === 0 && (
                      <p style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 6, fontStyle: 'italic' }}>
                        Aucun candidat d'un autre fournisseur.
                      </p>
                    )}
                    {linkResults.length > 0 && (
                      <div style={{ marginTop: 8, maxHeight: 200, overflowY: 'auto', border: '1px solid var(--border)', borderRadius: 8 }}>
                        {linkResults.map(c => (
                          <div key={c.id} onClick={() => setLinkPicked(c)}
                            style={{ padding: '8px 12px', cursor: 'pointer', borderBottom: '1px solid var(--border-subtle)', fontSize: 12 }}
                            onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-surface-2)'}
                            onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                            <div style={{ color: 'var(--text-primary)', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.designation}</div>
                            <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                              <span style={{ fontFamily: 'ui-monospace, monospace', color: 'var(--accent-light)' }}>{c.reference}</span>
                              {' · '}{c.fournisseur_nom}
                              {c.ean ? ` · EAN ${c.ean}` : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    )}
                    <p style={{ fontSize: 10, color: 'var(--text-muted)', marginTop: 6, fontStyle: 'italic' }}>
                      Un seul produit à la création. Pour lier plusieurs équivalents après, ouvrez l'onglet « Produits liés ».
                    </p>
                  </>
                )}
              </div>
            )}
            {!isCreate && (
              <div style={{ padding: 10, background: 'var(--bg-elevated)', borderRadius: 8, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8 }}>
                <Link2 size={13} color="var(--accent-light)" />
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  Pour gérer les liaisons cross-fournisseur, utilisez l'onglet <strong style={{ color: 'var(--text-primary)' }}>Produits liés</strong>.
                </span>
              </div>
            )}

            <div><label style={labelStyle}>Notes internes</label><textarea style={{...inputStyle, resize: 'vertical', minHeight: 80}} value={form.notes || ''} onChange={e => setForm({...form, notes: e.target.value})} /></div>
          </>
        )}

        {tab === 'pricing' && (() => {
          const prixVente = Number(form.prix_vente) || 0
          const marge = prixVente - computedRemise
          const margePct = prixVente > 0 ? (marge / prixVente) * 100 : 0
          const uqValue = form.uq_prix || 'PCE'
          const uqInList = UQ_OPTIONS.includes(uqValue)
          return (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16 }}>
              <div><label style={labelStyle}>Tarif fournisseur HT (€)</label><input type="number" step="0.01" style={inputStyle} value={form.tarif ?? ''} onChange={e => setForm({...form, tarif: e.target.value})} /></div>
              <div><label style={labelStyle}>Remise (%)</label><input type="number" step="0.01" style={inputStyle} value={form.reduction ?? ''} onChange={e => setForm({...form, reduction: e.target.value})} /></div>
              <div><label style={labelStyle}>Prix de vente HT (€)</label><input type="number" step="0.01" style={inputStyle} value={form.prix_vente ?? ''} onChange={e => setForm({...form, prix_vente: e.target.value})} /></div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div style={{ padding: 14, background: 'linear-gradient(135deg, var(--bg-surface-2) 0%, rgba(16,185,129,0.1) 100%)', borderRadius: 12, border: '1px solid var(--border-strong)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <p style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Prix net (remisé)</p>
                  <p style={{ fontSize: 22, fontWeight: 800, color: '#10b981' }}>{formatCurrency(computedRemise)}</p>
                </div>
                <Tag size={28} style={{ color: '#10b981', opacity: 0.5 }} />
              </div>
              <div style={{ padding: 14, background: 'var(--bg-elevated)', borderRadius: 12, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                <div>
                  <p style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase' }}>Marge</p>
                  <p style={{ fontSize: 22, fontWeight: 800, color: marge >= 0 ? 'var(--accent-light)' : 'var(--danger)' }}>
                    {prixVente > 0 ? `${formatCurrency(marge)}` : '—'}
                  </p>
                  {prixVente > 0 && (
                    <p style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 500 }}>{margePct.toFixed(1)}%</p>
                  )}
                </div>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 16, marginTop: 12 }}>
              <div><label style={labelStyle}>Unité de Prix</label><input type="number" style={inputStyle} value={form.unite_prix ?? ''} onChange={e => setForm({...form, unite_prix: e.target.value})} title="Prix pour X unités (ex: prix pour 100)" /></div>
              <div>
                <label style={labelStyle}>UQ Prix</label>
                <select style={inputStyle} value={uqInList ? uqValue : 'AUTRE'}
                  onChange={e => setForm({...form, uq_prix: e.target.value === 'AUTRE' && !uqInList ? uqValue : e.target.value})}>
                  {UQ_OPTIONS.map(o => <option key={o} value={o}>{o}</option>)}
                  {!uqInList && <option value={uqValue}>{uqValue}</option>}
                </select>
              </div>
              <div><label style={labelStyle}>Min Commande</label><input type="number" style={inputStyle} value={form.min_commande ?? ''} onChange={e => setForm({...form, min_commande: e.target.value})} /></div>
            </div>
          </>
          )
        })()}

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
