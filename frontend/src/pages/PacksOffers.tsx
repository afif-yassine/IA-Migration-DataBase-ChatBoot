import { useEffect, useState, useMemo, useCallback } from 'react'
import { Gift, Plus, Search, Trash2, Pencil, Eye, Calendar, Package, X, RotateCcw } from 'lucide-react'
import { getPacks, deletePack } from '../api/packs'
import { getSuppliers } from '../api/suppliers'
import { getProducts } from '../api/products'
import type { Pack } from '../types/pack'
import type { Supplier } from '../types/supplier'
import type { Product } from '../types/product'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import EmptyState from '../components/ui/EmptyState'
import Drawer from '../components/ui/Drawer'
import PackForm from '../components/packs/PackForm'
import PackDetailDrawer from '../components/packs/PackDetailDrawer'

function Th({ children }: { children: React.ReactNode }) {
  return (
    <th style={{ textAlign: 'left', padding: '10px 14px', fontSize: 10, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px', borderBottom: '1px solid var(--border-strong)', background: 'var(--bg-surface-2)', whiteSpace: 'nowrap', position: 'sticky', top: 0, zIndex: 2 }}>
      {children}
    </th>
  )
}

function Td({ children, bold = false, color }: { children: React.ReactNode; bold?: boolean; color?: string }) {
  return (
    <td style={{ padding: '10px 14px', fontSize: 12, fontWeight: bold ? 600 : 400, color: color ?? 'var(--text-secondary)', borderBottom: '1px solid var(--border-subtle)', verticalAlign: 'middle', whiteSpace: 'nowrap' }}>
      {children}
    </td>
  )
}

const selectStyle: React.CSSProperties = {
  background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)',
  borderRadius: 8, fontSize: 12, color: 'var(--text-primary)', padding: '6px 10px',
  outline: 'none', minWidth: 0,
}

export default function PacksOffers() {
  const [packs, setPacks] = useState<Pack[]>([])
  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Filters
  const [searchQuery, setSearchQuery] = useState('')
  const [supplierFilter, setSupplierFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

  // Product filter
  const [productSearch, setProductSearch] = useState('')
  const [productResults, setProductResults] = useState<Product[]>([])
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([])
  const [selectedProductLabels, setSelectedProductLabels] = useState<Record<number, string>>({})
  const [showProductDropdown, setShowProductDropdown] = useState(false)

  // Form Drawer
  const [formOpen, setFormOpen] = useState(false)
  const [editingPack, setEditingPack] = useState<Pack | null>(null)

  // Detail Drawer
  const [detailOpen, setDetailOpen] = useState(false)
  const [viewingPackId, setViewingPackId] = useState<number | null>(null)

  const load = useCallback(async () => {
    try {
      setLoading(true); setError(null)
      const [resPacks, resSuppliers] = await Promise.all([
        getPacks(undefined, selectedProductIds.length > 0 ? selectedProductIds : undefined),
        getSuppliers()
      ])
      setPacks(resPacks)
      setSuppliers(resSuppliers)
    }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }, [selectedProductIds])

  useEffect(() => { load() }, [load])

  // Product search for multi-select
  useEffect(() => {
    if (productSearch.length < 2) { setProductResults([]); return }
    const timer = setTimeout(() => {
      getProducts({ search: productSearch, per_page: 15 })
        .then(res => setProductResults(res.produits))
        .catch(console.error)
    }, 300)
    return () => clearTimeout(timer)
  }, [productSearch])

  const addProductFilter = (p: Product) => {
    if (selectedProductIds.includes(p.id)) return
    setSelectedProductIds(prev => [...prev, p.id])
    setSelectedProductLabels(prev => ({ ...prev, [p.id]: `${p.reference} — ${p.designation}` }))
    setProductSearch('')
    setShowProductDropdown(false)
  }

  const removeProductFilter = (id: number) => {
    setSelectedProductIds(prev => prev.filter(x => x !== id))
    setSelectedProductLabels(prev => { const n = { ...prev }; delete n[id]; return n })
  }

  const handleDelete = async (e: React.MouseEvent, p: Pack) => {
    e.stopPropagation()
    if (!confirm(`Supprimer le pack "${p.name}" ?\nLes produits contenus ne seront pas supprimés.`)) return
    try { await deletePack(p.id); load() }
    catch (err: any) { alert(err.message) }
  }

  const openForm = (p?: Pack) => {
    setEditingPack(p || null)
    setFormOpen(true)
  }

  const openDetail = (p: Pack) => {
    setViewingPackId(p.id)
    setDetailOpen(true)
  }

  const handleResetFilters = () => {
    setSearchQuery(''); setSupplierFilter(''); setStatusFilter('')
    setSelectedProductIds([]); setSelectedProductLabels({}); setProductSearch('')
  }

  const hasFilters = searchQuery || supplierFilter || statusFilter || selectedProductIds.length > 0

  // Frontend Filtering (search + supplier + status are client-side; product_ids is server-side)
  const filteredPacks = useMemo(() => {
    return packs.filter(p => {
      const matchSearch = !searchQuery || p.name.toLowerCase().includes(searchQuery.toLowerCase()) || (p.description && p.description.toLowerCase().includes(searchQuery.toLowerCase()))
      const matchSupplier = !supplierFilter || p.fournisseur_id.toString() === supplierFilter
      const matchStatus = !statusFilter || p.active.toString() === statusFilter
      return matchSearch && matchSupplier && matchStatus
    })
  }, [packs, searchQuery, supplierFilter, statusFilter])

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexShrink: 0 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px' }}>Packs & Offres</h2>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>Gérez vos offres groupées par fournisseur</p>
        </div>
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => openForm()}>Créer un pack</Button>
      </div>

      {/* ── Filter Bar ── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12, background: 'var(--bg-surface)', padding: 12, borderRadius: 12, border: '1px solid var(--border)', flexShrink: 0 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1.5 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              value={searchQuery} onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Nom ou description du pack…"
              style={{ ...selectStyle, width: '100%', paddingLeft: 30 }}
            />
          </div>
          <select style={{ ...selectStyle, flex: 1 }} value={supplierFilter} onChange={e => setSupplierFilter(e.target.value)}>
            <option value="">Fournisseur</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
          </select>
          <select style={{ ...selectStyle, flex: 0.7 }} value={statusFilter} onChange={e => setStatusFilter(e.target.value)}>
            <option value="">Statut</option>
            <option value="1">Actif</option>
            <option value="0">Inactif</option>
          </select>
          {hasFilters && (
            <button onClick={handleResetFilters} style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '4px 10px', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}>
              <RotateCcw size={12} /> Reset
            </button>
          )}
        </div>

        {/* Product filter row */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', flex: 1, minWidth: 200 }}>
            <Package size={14} style={{ position: 'absolute', left: 10, top: 9, color: 'var(--text-muted)' }} />
            <input
              value={productSearch}
              onChange={e => { setProductSearch(e.target.value); setShowProductDropdown(true) }}
              onFocus={() => setShowProductDropdown(true)}
              placeholder="Filtrer par produit (réf, désignation)…"
              style={{ ...selectStyle, width: '100%', paddingLeft: 30 }}
            />
            {showProductDropdown && productResults.length > 0 && (
              <div style={{
                position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 50,
                background: 'var(--bg-surface)', border: '1px solid var(--border)', borderRadius: 8,
                maxHeight: 200, overflowY: 'auto', boxShadow: '0 8px 24px rgba(0,0,0,0.3)',
              }}>
                {productResults.map(p => (
                  <div key={p.id} onClick={() => addProductFilter(p)}
                    style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 12, borderBottom: '1px solid var(--border-subtle)', display: 'flex', justifyContent: 'space-between' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-elevated)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <span><strong style={{ color: 'var(--accent-light)' }}>{p.reference}</strong> — {p.designation}</span>
                    <span style={{ color: 'var(--text-muted)', fontSize: 11 }}>{p.fournisseur_nom}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
          {selectedProductIds.length > 0 && (
            <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
              {selectedProductIds.map(id => (
                <span key={id} style={{
                  display: 'inline-flex', alignItems: 'center', gap: 4, padding: '3px 8px',
                  background: 'rgba(59,130,246,0.15)', color: 'var(--accent-light)', borderRadius: 6, fontSize: 11, fontWeight: 500,
                }}>
                  {selectedProductLabels[id]?.substring(0, 30) || `#${id}`}
                  <X size={12} style={{ cursor: 'pointer', opacity: 0.7 }} onClick={() => removeProductFilter(id)} />
                </span>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* ── Data Grid ── */}
      <div style={{ flex: 1, minHeight: 0, background: 'var(--bg-surface)', borderRadius: 12, border: '1px solid var(--border)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {loading ? <LoadingState message="Chargement des packs…" /> :
         error   ? <ErrorState message={error} onRetry={load} /> :
         filteredPacks.length === 0 ? <EmptyState icon={Gift} title="Aucun pack trouvé" description="Ajustez vos filtres ou créez un pack." action={<Button onClick={() => openForm()}>Créer un pack</Button>} /> : (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <Th>Nom du Pack</Th>
                  <Th>Fournisseur</Th>
                  <Th>Réduction</Th>
                  <Th>Contenu</Th>
                  <Th>Période</Th>
                  <Th>Statut</Th>
                  <Th>Actions</Th>
                </tr>
              </thead>
              <tbody>
                {filteredPacks.map(p => (
                  <tr
                    key={p.id}
                    onClick={() => openDetail(p)}
                    style={{ transition: 'background 0.15s', cursor: 'pointer' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-elevated)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <Td color="var(--text-primary)" bold>{p.name}</Td>
                    <Td>{p.fournisseur_nom}</Td>
                    <Td><Badge variant="blue">-{p.reduction}%</Badge></Td>
                    <Td>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <Package size={12} color="var(--text-muted)" />
                        <span style={{ fontSize: 12 }}>{p.item_count} produits</span>
                      </div>
                    </Td>
                    <Td>
                      {(p.start_date || p.end_date) ? (
                        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                          <Calendar size={12} color="var(--text-muted)" />
                          <span style={{ fontSize: 11 }}>{p.start_date || '…'} / {p.end_date || '…'}</span>
                        </div>
                      ) : <span style={{ color: 'var(--text-muted)' }}>—</span>}
                    </Td>
                    <Td>
                      {p.active === 1 ? <Badge variant="green">Actif</Badge> : <Badge variant="default">Inactif</Badge>}
                    </Td>
                    <Td>
                      <div style={{ display: 'flex', gap: 6 }} onClick={e => e.stopPropagation()}>
                        <button onClick={() => openDetail(p)} style={{ background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '4px 8px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, color: 'var(--text-muted)', fontSize: 11 }}>
                          <Eye size={12} /> Détails
                        </button>
                        <button onClick={() => openForm(p)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}>
                          <Pencil size={14} />
                        </button>
                        <button onClick={(e) => handleDelete(e, p)} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: 4 }}>
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ── Form Drawer ── */}
      <Drawer
        isOpen={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingPack ? `Modifier: ${editingPack.name}` : 'Nouveau Pack'}
        width={600}
      >
        <PackForm
          pack={editingPack}
          onSave={() => { setFormOpen(false); load() }}
          onCancel={() => setFormOpen(false)}
        />
      </Drawer>

      {/* ── Detail Drawer ── */}
      <PackDetailDrawer
        packId={viewingPackId}
        isOpen={detailOpen}
        onClose={() => setDetailOpen(false)}
      />
    </div>
  )
}
