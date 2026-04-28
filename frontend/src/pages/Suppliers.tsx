import { useEffect, useState } from 'react'
import { Truck, Mail, Phone, MapPin, Package, Plus, Pencil, Trash2 } from 'lucide-react'
import { getSuppliers, createSupplier, updateSupplier, deleteSupplier } from '../api/suppliers'
import type { Supplier, SupplierCreate } from '../types/supplier'
import { Card } from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import EmptyState from '../components/ui/EmptyState'

/* ─── Supplier modal ───────────────────────────────────────────────── */
function SupplierModal({ supplier, onClose, onSaved }: { supplier: Supplier | null; onClose: () => void; onSaved: () => void }) {
  const [form, setForm] = useState<SupplierCreate>({
    nom: supplier?.nom ?? '',
    contact: supplier?.contact ?? '',
    telephone: supplier?.telephone ?? '',
    email: supplier?.email ?? '',
    adresse: supplier?.adresse ?? '',
    notes: supplier?.notes ?? '',
  })
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    try { setLoading(true); setError(null); supplier ? await updateSupplier(supplier.id, form) : await createSupplier(form); onSaved() }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }

  const inputStyle: React.CSSProperties = {
    width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)',
    borderRadius: 8, fontSize: 13, color: 'var(--text-primary)', padding: '7px 10px', outline: 'none',
  }
  const labelStyle: React.CSSProperties = { fontSize: 11, fontWeight: 600, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.06em', marginBottom: 5, display: 'block' }

  const field = (label: string, key: keyof SupplierCreate, type = 'text') => (
    <div>
      <label style={labelStyle}>{label}</label>
      <input type={type} value={form[key] as string} onChange={(e) => setForm((f) => ({ ...f, [key]: e.target.value }))} style={inputStyle}
        onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--accent)' }}
        onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--border)' }}
      />
    </div>
  )

  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 50, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.65)', backdropFilter: 'blur(4px)' }} onClick={onClose}>
      <div style={{ background: 'var(--bg-surface)', border: '1px solid var(--border-strong)', borderRadius: 14, boxShadow: 'var(--shadow-xl)', width: '100%', maxWidth: 480, margin: '0 16px' }} onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--border)' }}>
          <h3 style={{ fontSize: 15, fontWeight: 600, color: 'var(--text-primary)' }}>{supplier ? 'Modifier le fournisseur' : 'Nouveau fournisseur'}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: 20, cursor: 'pointer', lineHeight: 1, padding: '2px 6px', borderRadius: 6 }}>×</button>
        </div>
        <form onSubmit={handleSubmit} style={{ padding: '20px', display: 'flex', flexDirection: 'column', gap: 14 }}>
          {field('Nom *', 'nom')}
          {field('Contact', 'contact')}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            {field('Téléphone', 'telephone', 'tel')}
            {field('Email', 'email', 'email')}
          </div>
          {field('Adresse', 'adresse')}
          <div>
            <label style={labelStyle}>Notes</label>
            <textarea value={form.notes} onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))} rows={3}
              style={{ ...inputStyle, resize: 'none' }}
              onFocus={(e) => { e.currentTarget.style.borderColor = 'var(--accent)' }}
              onBlur={(e) => { e.currentTarget.style.borderColor = 'var(--border)' }}
            />
          </div>
          {error && <p style={{ fontSize: 12, color: 'var(--danger)' }}>{error}</p>}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, paddingTop: 4 }}>
            <Button variant="ghost" type="button" onClick={onClose}>Annuler</Button>
            <Button variant="primary" type="submit" loading={loading}>{supplier ? 'Enregistrer' : 'Créer'}</Button>
          </div>
        </form>
      </div>
    </div>
  )
}

/* ─── Supplier card ────────────────────────────────────────────────── */
function SupplierCard({ s, onEdit, onDelete }: { s: Supplier; onEdit: () => void; onDelete: () => void }) {
  return (
    <Card padded>
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 12, marginBottom: 16 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div style={{ width: 38, height: 38, borderRadius: 10, background: 'rgba(59,130,246,0.10)', border: '1px solid rgba(59,130,246,0.20)', display: 'flex', alignItems: 'center', justifyContent: 'center', color: '#60a5fa', flexShrink: 0 }}>
            <Truck size={17} />
          </div>
          <div>
            <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 1 }}>{s.nom}</p>
            {s.contact && <p style={{ fontSize: 12, color: 'var(--text-muted)' }}>{s.contact}</p>}
          </div>
        </div>
        <Badge variant="blue"><Package size={10} />{s.nb_produits} produit{s.nb_produits !== 1 ? 's' : ''}</Badge>
      </div>

      {/* Contact info */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginBottom: 14 }}>
        {s.email && <p style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-muted)' }}><Mail size={11} style={{ flexShrink: 0 }} />{s.email}</p>}
        {s.telephone && <p style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-muted)' }}><Phone size={11} style={{ flexShrink: 0 }} />{s.telephone}</p>}
        {s.adresse && <p style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text-muted)' }}><MapPin size={11} style={{ flexShrink: 0 }} />{s.adresse}</p>}
      </div>

      {s.notes && (
        <p style={{ fontSize: 12, color: 'var(--text-muted)', fontStyle: 'italic', borderTop: '1px solid var(--border)', paddingTop: 12, marginBottom: 12 }}>{s.notes}</p>
      )}

      {/* Actions */}
      <div style={{ display: 'flex', gap: 8 }}>
        <Button size="sm" variant="secondary" icon={<Pencil size={12} />} onClick={onEdit} style={{ flex: 1, justifyContent: 'center' }}>Modifier</Button>
        <Button size="sm" variant="danger"    icon={<Trash2 size={12} />}  onClick={onDelete} style={{ flex: 1, justifyContent: 'center' }}>Supprimer</Button>
      </div>
    </Card>
  )
}

/* ─── Page ─────────────────────────────────────────────────────────── */
export default function Suppliers() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modal, setModal] = useState<'create' | Supplier | null>(null)

  const load = async () => {
    try { setLoading(true); setError(null); setSuppliers(await getSuppliers()) }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  const handleDelete = async (s: Supplier) => {
    if (!confirm(`⚠️ ATTENTION: Voulez-vous vraiment supprimer le fournisseur "${s.nom}" ?\n\nSi ce fournisseur possède des produits, ils risquent d'être supprimés ou orphelins. Cette action est irréversible.`)) return
    try { await deleteSupplier(s.id, { deleteProducts: true }); load() }
    catch (e: any) { alert(e.message) }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1200 }}>
      {/* Page header */}
      <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ fontSize: 22, fontWeight: 700, color: 'var(--text-primary)', letterSpacing: '-0.03em', lineHeight: 1.2, marginBottom: 4 }}>Fournisseurs</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{suppliers.length} fournisseur{suppliers.length !== 1 ? 's' : ''} enregistré{suppliers.length !== 1 ? 's' : ''}</p>
        </div>
        <Button variant="primary" size="sm" icon={<Plus size={13} />} onClick={() => setModal('create')}>
          Nouveau fournisseur
        </Button>
      </div>

      {loading ? <LoadingState message="Chargement des fournisseurs…" /> :
       error   ? <ErrorState message={error} onRetry={load} /> :
       suppliers.length === 0
         ? <EmptyState icon={Truck} title="Aucun fournisseur" description="Créez votre premier fournisseur pour commencer." action={<Button onClick={() => setModal('create')}>Créer un fournisseur</Button>} />
         : (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 16 }}>
            {suppliers.map((s) => (
              <SupplierCard key={s.id} s={s} onEdit={() => setModal(s)} onDelete={() => handleDelete(s)} />
            ))}
          </div>
        )}

      {modal && (
        <SupplierModal
          supplier={modal === 'create' ? null : modal}
          onClose={() => setModal(null)}
          onSaved={() => { setModal(null); load() }}
        />
      )}
    </div>
  )
}
