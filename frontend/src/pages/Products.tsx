import { useEffect, useState, useCallback, useMemo, useRef } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Search, Package, Image as ImageIcon, Plus, RotateCcw, ChevronRight, ChevronDown, Download, Upload, Check, CheckCircle, Edit2, Trash2, Database, Loader2 } from 'lucide-react'
import { getProducts } from '../api/products'
import type { Product } from '../types/product'
import Button from '../components/ui/Button'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import EmptyState from '../components/ui/EmptyState'
import Drawer from '../components/ui/Drawer'
import Badge from '../components/ui/Badge'
import ProductForm from '../components/products/ProductForm'
import SimilarProducts from '../components/products/SimilarProducts'
import LinkedProducts from '../components/products/LinkedProducts'
import { Link2 } from 'lucide-react'
import { formatCurrency } from '../lib/utils'
import { getSuppliers } from '../api/suppliers'
import { getCategoryTree } from '../api/categories'
import apiClient from '../api/client'
import type { Supplier } from '../types/supplier'
import type { Univers, Famille, SousFamille } from '../types/category'

const PER_PAGE = 50

/* ─── Compact Table Helpers ─────────────────────────────────────────── */
function Th({ children, w }: { children: React.ReactNode; w?: number }) {
  return (
    <th style={{
      textAlign: 'left', padding: '8px 10px', fontSize: 10, fontWeight: 700,
      color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.5px',
      borderBottom: '1px solid var(--border-strong)', background: 'var(--bg-surface-2)',
      whiteSpace: 'nowrap', width: w ?? undefined, position: 'sticky', top: 0, zIndex: 2,
    }}>
      {children}
    </th>
  )
}

function Td({ children, mono, color, bold, align }: { children: React.ReactNode; mono?: boolean; color?: string; bold?: boolean; align?: 'right' | 'center' }) {
  return (
    <td style={{
      padding: '8px 10px', fontSize: 12, fontWeight: bold ? 600 : 400,
      color: color ?? 'var(--text-secondary)',
      fontFamily: mono ? 'ui-monospace, monospace' : undefined,
      borderBottom: '1px solid var(--border-subtle)', verticalAlign: 'middle',
      whiteSpace: 'nowrap', textAlign: align ?? 'left',
    }}>
      {children}
    </td>
  )
}

const selectStyle: React.CSSProperties = {
  background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)',
  borderRadius: 8, fontSize: 12, color: 'var(--text-primary)', padding: '6px 10px',
  outline: 'none', minWidth: 0, flex: 1,
}
const inputSmStyle: React.CSSProperties = {
  ...selectStyle, width: 80, flex: 'none',
}

export default function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [searchParams, setSearchParams] = useSearchParams()

  const [suppliers, setSuppliers] = useState<Supplier[]>([])
  const [tree, setTree] = useState<Univers[]>([])

  // Parse filters from URL
  const selectedUniversId = searchParams.get('univers_id') ? Number(searchParams.get('univers_id')) : undefined
  const selectedFamilleId = searchParams.get('famille_id') ? Number(searchParams.get('famille_id')) : undefined
  const selectedSousFamilleId = searchParams.get('sous_famille_id') ? Number(searchParams.get('sous_famille_id')) : undefined
  const selectedFournisseurId = searchParams.get('fournisseur_id') ? Number(searchParams.get('fournisseur_id')) : undefined
  const currentSearch = searchParams.get('search') || ''
  const currentPage = searchParams.get('page') ? Number(searchParams.get('page')) : 1
  const prixMin = searchParams.get('prix_min') ? Number(searchParams.get('prix_min')) : undefined
  const prixMax = searchParams.get('prix_max') ? Number(searchParams.get('prix_max')) : undefined

  const [searchInput, setSearchInput] = useState(currentSearch)
  const [prixMinInput, setPrixMinInput] = useState(prixMin?.toString() ?? '')
  const [prixMaxInput, setPrixMaxInput] = useState(prixMax?.toString() ?? '')

  // Expanded rows (linked child rows)
  const [expanded, setExpanded] = useState<Set<number>>(new Set())
  const toggleExpand = (id: number) => {
    setExpanded(prev => {
      const n = new Set(prev)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)
  const [drawerTab, setDrawerTab] = useState<'edit' | 'linked' | 'similar'>('edit')

  // Import state
  const [importOpen, setImportOpen] = useState(false)
  const [importStats, setImportStats] = useState<any>(null)
  const [importSourceData, setImportSourceData] = useState<any>(null)
  const [importing, setImporting] = useState(false)
  const [selectedActions, setSelectedActions] = useState<Set<string>>(new Set())
  const importFileRef = useRef<HTMLInputElement>(null)

  const toggleAction = (key: string) => {
    setSelectedActions(prev => {
      const next = new Set(prev)
      next.has(key) ? next.delete(key) : next.add(key)
      return next
    })
  }

  const selectAll = (prefix: string, items: any[]) => {
    setSelectedActions(prev => {
      const next = new Set(prev)
      const keys = items.map((_: any, i: number) => `${prefix}-${i}`)
      const allSelected = keys.every(k => next.has(k))
      keys.forEach(k => allSelected ? next.delete(k) : next.add(k))
      return next
    })
  }

  const handleImportAnalyze = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0]) return
    const file = e.target.files[0]
    setImporting(true)
    try {
      // Read the file to keep source_data for apply step
      const text = await file.text()
      const sourceData = JSON.parse(text)
      setImportSourceData(sourceData)

      // Send to analyze endpoint
      const formData = new FormData()
      formData.append('file', file)
      const { data: stats } = await apiClient.post('/produits/import/analyze', formData, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: 120000,
      })
      setImportStats(stats)

      // Pre-select all actions
      const initial = new Set<string>()
      stats.diff.added.forEach((_: any, i: number) => initial.add(`add-${i}`))
      stats.diff.modified.forEach((_: any, i: number) => initial.add(`update-${i}`))
      stats.diff.deleted.forEach((_: any, i: number) => initial.add(`delete-${i}`))
      setSelectedActions(initial)
    } catch (err: any) {
      alert('Erreur: ' + err.message)
    } finally {
      setImporting(false)
      if (importFileRef.current) importFileRef.current.value = ''
    }
  }

  const handleImportApply = async () => {
    if (!importStats || !importSourceData) return
    setImporting(true)
    try {
      const add_ids: any[] = []
      const update_ids: number[] = []
      const delete_ids: number[] = []

      importStats.diff.added.forEach((item: any, i: number) => {
        if (selectedActions.has(`add-${i}`)) {
          add_ids.push(item.id ?? i)
        }
      })
      importStats.diff.modified.forEach((item: any, i: number) => {
        if (selectedActions.has(`update-${i}`)) {
          update_ids.push(item.id)
        }
      })
      importStats.diff.deleted.forEach((item: any, i: number) => {
        if (selectedActions.has(`delete-${i}`)) {
          delete_ids.push(item.id)
        }
      })

      await apiClient.post('/produits/import/apply', {
        add_ids, update_ids, delete_ids,
        source_data: importSourceData,
      }, { timeout: 120000 })

      setImportOpen(false)
      setImportStats(null)
      setImportSourceData(null)
      load()
    } catch (err: any) {
      alert('Erreur: ' + err.message)
    } finally {
      setImporting(false)
    }
  }

  useEffect(() => {
    getSuppliers().then(setSuppliers).catch(console.error)
    getCategoryTree().then(setTree).catch(console.error)
  }, [])

  const load = useCallback(async () => {
    try {
      setLoading(true); setError(null);
      const res = await getProducts({
        page: currentPage, per_page: PER_PAGE, search: currentSearch,
        univers_id: selectedUniversId, famille_id: selectedFamilleId,
        sous_famille_id: selectedSousFamilleId, fournisseur_id: selectedFournisseurId,
        prix_min: prixMin, prix_max: prixMax,
      })
      setProducts(res.produits); setTotal(res.total); setTotalPages(res.total_pages)
    } catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }, [currentPage, currentSearch, selectedUniversId, selectedFamilleId, selectedSousFamilleId, selectedFournisseurId, prixMin, prixMax])

  useEffect(() => { load() }, [load])

  const updateParams = (updates: Record<string, string | null>) => {
    setSearchParams(prev => {
      const newParams = new URLSearchParams(prev)
      let hasFilterChange = false
      for (const [key, value] of Object.entries(updates)) {
        if (value) newParams.set(key, value)
        else newParams.delete(key)
        if (key !== 'page') hasFilterChange = true
      }
      if (hasFilterChange) newParams.set('page', '1')
      return newParams
    })
  }

  const applySearch = () => updateParams({ search: searchInput || null })
  const applyPriceRange = () => updateParams({
    prix_min: prixMinInput || null,
    prix_max: prixMaxInput || null,
  })

  const handleResetFilters = () => {
    setSearchInput('')
    setPrixMinInput('')
    setPrixMaxInput('')
    setSearchParams(new URLSearchParams())
  }

  const hasFilters = currentSearch || selectedUniversId || selectedFamilleId || selectedSousFamilleId || selectedFournisseurId || prixMin || prixMax

  // Derived filter arrays
  const activeUnivers = useMemo(() => tree.find(u => u.id === selectedUniversId), [tree, selectedUniversId])
  const activeFamille = useMemo(() => {
    if (selectedFamilleId) {
      for (const u of tree) {
        const f = u.familles.find(f => f.id === selectedFamilleId)
        if (f) return f
      }
    }
    return undefined
  }, [tree, selectedFamilleId])

  const getBreadcrumb = () => {
    const parts = []
    if (selectedUniversId && activeUnivers) parts.push(activeUnivers.nom)
    if (selectedFamilleId && activeFamille) parts.push(activeFamille.nom)
    if (selectedSousFamilleId && activeFamille) {
      const sf = activeFamille.sous_familles?.find(s => s.id === selectedSousFamilleId)
      if (sf) parts.push(sf.nom)
    }
    return parts.length > 0 ? parts.join(' › ') : null
  }

  const openDrawer = (p?: Product) => {
    setSelectedProduct(p || null)
    setDrawerTab(p ? 'edit' : 'edit')
    setDrawerOpen(true)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      {/* ── Header ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12, flexShrink: 0 }}>
        <div>
          <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px' }}>Catalogue Produits</h2>
          <p style={{ fontSize: 12, color: 'var(--accent-light)', fontWeight: 500 }}>
            {getBreadcrumb() && <span>{getBreadcrumb()} — </span>}
            {total.toLocaleString('fr-FR')} références
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="secondary" icon={<Download size={14} />} onClick={() => {
            const a = document.createElement('a')
            a.href = '/api/export/products'
            a.download = ''
            document.body.appendChild(a)
            a.click()
            document.body.removeChild(a)
          }}>Export JSON</Button>
          <Button variant="secondary" icon={<Upload size={14} />} onClick={() => { setImportOpen(true); setImportStats(null); setImportSourceData(null) }}>Importer JSON</Button>
          <Button variant="primary" icon={<Plus size={14} />} onClick={() => openDrawer()}>Ajouter</Button>
        </div>
      </div>

      {/* ── Filter Bar ── */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12, background: 'var(--bg-surface)', padding: 12, borderRadius: 12, border: '1px solid var(--border)', flexShrink: 0 }}>
        {/* Row 1: Search + Category + Supplier */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 2 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
            <input
              value={searchInput} onChange={(e) => setSearchInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && applySearch()}
              onBlur={applySearch}
              placeholder="Réf, désignation, EAN…"
              style={{ ...selectStyle, flex: 'none', width: '100%', paddingLeft: 30 }}
            />
          </div>
          <select style={selectStyle} value={selectedFournisseurId || ''} onChange={e => updateParams({ fournisseur_id: e.target.value || null })}>
            <option value="">Fournisseur</option>
            {suppliers.map(s => <option key={s.id} value={s.id}>{s.nom}</option>)}
          </select>
          <select style={selectStyle} value={selectedUniversId || ''} onChange={e => updateParams({ univers_id: e.target.value || null, famille_id: null, sous_famille_id: null })}>
            <option value="">Univers</option>
            {tree.map(u => <option key={u.id} value={u.id}>{u.nom}</option>)}
          </select>
          <select style={selectStyle} value={selectedFamilleId || ''} onChange={e => updateParams({ famille_id: e.target.value || null, sous_famille_id: null })} disabled={!selectedUniversId}>
            <option value="">Famille</option>
            {activeUnivers?.familles.map((f: Famille) => <option key={f.id} value={f.id}>{f.nom}</option>)}
          </select>
          <select style={selectStyle} value={selectedSousFamilleId || ''} onChange={e => updateParams({ sous_famille_id: e.target.value || null })} disabled={!selectedFamilleId}>
            <option value="">Sous-fam.</option>
            {activeFamille?.sous_familles?.map((sf: SousFamille) => <option key={sf.id} value={sf.id}>{sf.nom}</option>)}
          </select>
        </div>
        {/* Row 2: Price range + Reset */}
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontWeight: 600 }}>Prix:</span>
          <input type="number" placeholder="Min" style={inputSmStyle} value={prixMinInput} onChange={e => setPrixMinInput(e.target.value)} onBlur={applyPriceRange} />
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>—</span>
          <input type="number" placeholder="Max" style={inputSmStyle} value={prixMaxInput} onChange={e => setPrixMaxInput(e.target.value)} onBlur={applyPriceRange} />
          <div style={{ flex: 1 }} />
          {hasFilters && (
            <button onClick={handleResetFilters} style={{ display: 'flex', alignItems: 'center', gap: 4, background: 'none', border: '1px solid var(--border-subtle)', borderRadius: 6, padding: '4px 10px', color: 'var(--text-muted)', cursor: 'pointer', fontSize: 11, fontWeight: 600 }}>
              <RotateCcw size={12} /> Réinitialiser
            </button>
          )}
        </div>
      </div>

      {/* ── Data Grid ── */}
      <div style={{ flex: 1, minHeight: 0, background: 'var(--bg-surface)', borderRadius: 12, border: '1px solid var(--border)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {loading ? <LoadingState message="Chargement…" /> :
         error   ? <ErrorState message={error} onRetry={load} /> :
         products.length === 0 ? <EmptyState icon={Package} title="Aucun résultat" description="Modifiez vos filtres." /> : (
          <div style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'collapse', minWidth: 1100 }}>
              <thead>
                <tr>
                  <Th w={28}> </Th>
                  <Th w={120}>Référence</Th>
                  <Th>Désignation</Th>
                  <Th w={100}>Fournisseur</Th>
                  <Th w={100}>Sous-famille</Th>
                  <Th w={100}>EAN</Th>
                  <Th w={60}>Cond.</Th>
                  <Th w={75}>Tarif</Th>
                  <Th w={75}>P. Vente</Th>
                  <Th w={75}>Remisé</Th>
                  <Th w={50}>Rem.%</Th>
                  <Th w={50}>UQ</Th>
                  <Th w={40}>Min</Th>
                  <Th w={60}>Liés</Th>
                </tr>
              </thead>
              <tbody>
                {products.map(p => {
                  const hasLinked = !!(p.alias_count && p.alias_count > 0 && p.aliases && p.aliases.length > 0)
                  const isExpanded = expanded.has(p.id)
                  return (
                  <>
                  <tr
                    key={p.id}
                    onClick={() => openDrawer(p)}
                    style={{ transition: 'background 0.15s', cursor: 'pointer' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-elevated)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <Td>
                      {hasLinked ? (
                        <span
                          onClick={(e) => { e.stopPropagation(); toggleExpand(p.id) }}
                          style={{ cursor: 'pointer', display: 'inline-flex', color: 'var(--accent-light)' }}
                          title={isExpanded ? 'Réduire' : 'Voir produits liés'}
                        >
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                        </span>
                      ) : null}
                    </Td>
                    <Td mono color="var(--accent-light)" bold>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        {p.has_image === 1 && <ImageIcon size={12} style={{ color: 'var(--text-muted)', flexShrink: 0 }} />}
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}>{p.reference || '—'}</span>
                      </div>
                    </Td>
                    <Td color="var(--text-primary)">
                      <span style={{ display: 'block', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.designation}</span>
                    </Td>
                    <Td>
                      <span style={{ fontSize: 11, fontWeight: 500 }}>{p.fournisseur_nom || '—'}</span>
                    </Td>
                    <Td>
                      <span style={{ fontSize: 11 }}>{p.sous_famille_nom || '—'}</span>
                    </Td>
                    <Td mono>
                      <span style={{ fontSize: 11 }}>{p.ean || '—'}</span>
                    </Td>
                    <Td>
                      <span style={{ fontSize: 11 }}>{p.conditionnement || '—'}</span>
                    </Td>
                    <Td mono align="right">{p.tarif ? formatCurrency(p.tarif) : '—'}</Td>
                    <Td mono align="right">{p.prix_vente ? formatCurrency(p.prix_vente) : '—'}</Td>
                    <Td mono align="right" color="#10b981" bold>{p.prix_remise ? formatCurrency(p.prix_remise) : '—'}</Td>
                    <Td align="right" color="#fbbf24">{p.reduction ? `${p.reduction}%` : '—'}</Td>
                    <Td><span style={{ fontSize: 11 }}>{p.uq_prix || '—'}</span></Td>
                    <Td align="center">{p.min_commande ?? '—'}</Td>
                    <Td align="center">
                      {p.alias_count && p.alias_count > 0 ? (
                        <span
                          onClick={(e) => { e.stopPropagation(); setSelectedProduct(p); setDrawerTab('linked'); setDrawerOpen(true) }}
                          style={{
                            display: 'inline-flex', alignItems: 'center', gap: 3, padding: '2px 7px',
                            background: 'rgba(59,130,246,0.15)', color: 'var(--accent-light)',
                            borderRadius: 6, fontSize: 11, fontWeight: 600, cursor: 'pointer',
                          }}
                          title="Voir produits liés"
                        >
                          <Link2 size={10} /> {p.alias_count}
                        </span>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>0</span>
                      )}
                    </Td>
                  </tr>
                  {hasLinked && isExpanded && p.aliases.map(a => (
                    <tr key={`a-${p.id}-${a.id}`}
                        onClick={() => { /* open drawer for the linked product if available in current list */
                          const target = products.find(x => x.id === a.id)
                          if (target) openDrawer(target)
                        }}
                        style={{ background: 'rgba(59,130,246,0.05)', cursor: 'pointer' }}>
                      <Td> </Td>
                      <Td mono color="var(--accent-light)">
                        <span style={{ paddingLeft: 16, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                          <Link2 size={10} /> {a.reference || '—'}
                        </span>
                      </Td>
                      <Td color="var(--text-secondary)">
                        <span style={{ display: 'block', maxWidth: 280, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{a.designation}</span>
                      </Td>
                      <Td><span style={{ fontSize: 11, fontWeight: 500 }}>{a.fournisseur_nom || '—'}</span></Td>
                      <Td><span style={{ fontSize: 11, color: 'var(--text-muted)' }}>—</span></Td>
                      <Td mono><span style={{ fontSize: 11 }}>—</span></Td>
                      <Td><span style={{ fontSize: 11 }}>—</span></Td>
                      <Td mono align="right">{a.tarif ? formatCurrency(a.tarif) : '—'}</Td>
                      <Td mono align="right">—</Td>
                      <Td mono align="right" color="#10b981" bold>{a.prix_remise ? formatCurrency(a.prix_remise) : '—'}</Td>
                      <Td align="right" color="#fbbf24">{a.reduction ? `${a.reduction}%` : '—'}</Td>
                      <Td><span style={{ fontSize: 11 }}>—</span></Td>
                      <Td align="center">—</Td>
                      <Td align="center"><span style={{ fontSize: 11, color: 'var(--text-muted)' }}>lié</span></Td>
                    </tr>
                  ))}
                  </>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!loading && !error && totalPages > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 16px', background: 'var(--bg-surface-2)', borderTop: '1px solid var(--border)', flexShrink: 0 }}>
            <p style={{ fontSize: 12, color: 'var(--text-muted)', fontWeight: 500 }}>
              Page {currentPage}/{totalPages} — {total.toLocaleString('fr-FR')} résultats
            </p>
            <div style={{ display: 'flex', gap: 6 }}>
              <Button size="sm" variant="secondary" disabled={currentPage <= 1} onClick={() => updateParams({ page: String(Math.max(1, currentPage - 1)) })}>Préc.</Button>
              <Button size="sm" variant="secondary" disabled={currentPage >= totalPages} onClick={() => updateParams({ page: String(Math.min(totalPages, currentPage + 1)) })}>Suiv.</Button>
            </div>
          </div>
        )}
      </div>

      {/* ── Drawer ── */}
      <Drawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={selectedProduct ? selectedProduct.reference || selectedProduct.designation : 'Nouveau produit'}
        width={750}
      >
        {selectedProduct && (
          <div style={{ display: 'flex', gap: 2, marginBottom: 16 }}>
            {([
              { id: 'edit', label: 'Fiche produit' },
              { id: 'linked', label: `Produits liés${selectedProduct.alias_count ? ` (${selectedProduct.alias_count})` : ''}` },
              { id: 'similar', label: 'Produits similaires' },
            ] as const).map((t, i, arr) => (
              <button key={t.id} onClick={() => setDrawerTab(t.id)}
                style={{
                  flex: 1, padding: '8px 12px', fontSize: 12, fontWeight: 600, cursor: 'pointer',
                  background: drawerTab === t.id ? 'var(--accent)' : 'var(--bg-elevated)',
                  color: drawerTab === t.id ? '#fff' : 'var(--text-muted)',
                  border: 'none',
                  borderRadius: i === 0 ? '8px 0 0 8px' : i === arr.length - 1 ? '0 8px 8px 0' : '0',
                }}
              >{t.label}</button>
            ))}
          </div>
        )}

        {drawerTab === 'edit' ? (
          <ProductForm
            product={selectedProduct}
            onSave={() => { setDrawerOpen(false); load() }}
            onCancel={() => setDrawerOpen(false)}
          />
        ) : drawerTab === 'linked' && selectedProduct ? (
          <LinkedProducts productId={selectedProduct.id} onChanged={load} />
        ) : drawerTab === 'similar' && selectedProduct ? (
          <SimilarProducts productId={selectedProduct.id} onLinked={load} sourceProductId={selectedProduct.id} />
        ) : null}
      </Drawer>

      {/* ── Import JSON Drawer ── */}
      <Drawer isOpen={importOpen} onClose={() => setImportOpen(false)} title="Import Sélectif de Produits" width={700}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {!importStats ? (
            <div style={{ border: '2px dashed var(--border-strong)', borderRadius: 12, padding: 40, textAlign: 'center', background: 'var(--bg-elevated)' }}>
              <Database size={32} color="var(--accent-light)" style={{ marginBottom: 12 }} />
              <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>Sélectionnez un fichier JSON</h3>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20, maxWidth: 420, margin: '0 auto 20px auto' }}>
                Uploadez un fichier JSON exporté (format <code style={{ background: 'var(--bg-surface-2)', padding: '2px 6px', borderRadius: 4, fontSize: 11 }}>tvis_produits_v1</code>). Le système va détecter les ajouts, modifications et suppressions.
              </p>
              <input ref={importFileRef} type="file" accept=".json" style={{ display: 'none' }} onChange={handleImportAnalyze} />
              <Button onClick={() => importFileRef.current?.click()} disabled={importing} icon={importing ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <Upload size={14} />}>
                {importing ? 'Analyse en cours…' : 'Choisir un fichier .json'}
              </Button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              {/* Summary */}
              <div style={{ display: 'flex', gap: 12, background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: 8, padding: 16 }}>
                <CheckCircle size={20} color="#10b981" style={{ flexShrink: 0 }} />
                <div>
                  <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Fichier analysé</p>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>{importStats.message}</p>
                </div>
              </div>

              {/* Stats cards */}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                <div style={{ background: 'var(--bg-surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: 14 }}>
                  <h4 style={{ fontSize: 11, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 8 }}>Base actuelle</h4>
                  <p style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>{importStats.db_stats.total.toLocaleString('fr-FR')}<span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}> produits</span></p>
                </div>
                <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent)', borderRadius: 8, padding: 14 }}>
                  <h4 style={{ fontSize: 11, fontWeight: 700, color: 'var(--accent-light)', textTransform: 'uppercase', marginBottom: 8 }}>Fichier importé</h4>
                  <p style={{ fontSize: 22, fontWeight: 800, color: 'var(--text-primary)', margin: 0 }}>{importStats.import_stats.total.toLocaleString('fr-FR')}<span style={{ fontSize: 12, fontWeight: 500, color: 'var(--text-muted)' }}> produits</span></p>
                </div>
              </div>

              {/* Diff report */}
              {(importStats.diff.added.length > 0 || importStats.diff.modified.length > 0 || importStats.diff.deleted.length > 0) ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>

                  {/* ADDED */}
                  {importStats.diff.added.length > 0 && (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <h5 style={{ fontSize: 12, fontWeight: 700, color: '#10b981', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                          <Plus size={14} /> Nouveaux produits ({importStats.diff.added.length})
                        </h5>
                        <button onClick={() => selectAll('add', importStats.diff.added)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--accent-light)', fontWeight: 600 }}>Tout sélect./désélect.</button>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 180, overflowY: 'auto' }}>
                        {importStats.diff.added.map((item: any, idx: number) => {
                          const key = `add-${idx}`
                          const sel = selectedActions.has(key)
                          return (
                            <div key={idx} onClick={() => toggleAction(key)} style={{ cursor: 'pointer', fontSize: 12, background: sel ? 'rgba(16,185,129,0.08)' : 'var(--bg-surface)', padding: '8px 12px', borderRadius: 6, border: `1px solid ${sel ? 'rgba(16,185,129,0.3)' : 'var(--border)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'all 0.15s' }}>
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
                                <div style={{ width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border-strong)', background: sel ? '#10b981' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                  {sel && <Check size={11} color="white" />}
                                </div>
                                <span style={{ fontFamily: 'monospace', fontWeight: 600, color: 'var(--accent-light)', flexShrink: 0 }}>{item.reference || '—'}</span>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.designation}</span>
                              </div>
                              <Badge variant={sel ? 'success' : 'default'} size="sm">{sel ? 'Ajouter' : 'Ignorer'}</Badge>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* MODIFIED */}
                  {importStats.diff.modified.length > 0 && (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <h5 style={{ fontSize: 12, fontWeight: 700, color: '#3b82f6', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                          <Edit2 size={14} /> Modifications ({importStats.diff.modified.length})
                        </h5>
                        <button onClick={() => selectAll('update', importStats.diff.modified)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--accent-light)', fontWeight: 600 }}>Tout sélect./désélect.</button>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 250, overflowY: 'auto' }}>
                        {importStats.diff.modified.map((item: any, idx: number) => {
                          const key = `update-${idx}`
                          const sel = selectedActions.has(key)
                          return (
                            <div key={idx} onClick={() => toggleAction(key)} style={{ cursor: 'pointer', fontSize: 12, background: sel ? 'rgba(59,130,246,0.08)' : 'var(--bg-surface)', padding: '10px 14px', borderRadius: 8, border: `1px solid ${sel ? 'rgba(59,130,246,0.3)' : 'var(--border)'}`, transition: 'all 0.15s' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, alignItems: 'center' }}>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <div style={{ width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border-strong)', background: sel ? '#3b82f6' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                    {sel && <Check size={11} color="white" />}
                                  </div>
                                  <span style={{ fontFamily: 'monospace', fontWeight: 600, color: 'var(--accent-light)' }}>{item.reference || '—'}</span>
                                  <span style={{ fontWeight: 600, color: 'var(--text-primary)' }}>{item.designation?.substring(0, 40)}{item.designation?.length > 40 ? '…' : ''}</span>
                                </div>
                                <Badge variant={sel ? 'blue' : 'default'} size="sm">{sel ? 'Mettre à jour' : 'Garder'}</Badge>
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 24 }}>
                                {item.changes.map((c: any, ci: number) => (
                                  <div key={ci} style={{ fontSize: 11, color: sel ? 'var(--text-secondary)' : 'var(--text-muted)', opacity: sel ? 1 : 0.5 }}>
                                    • <strong>{c.label}</strong>: <span style={{ textDecoration: 'line-through', opacity: 0.6 }}>{c.old || '∅'}</span> → <span style={{ color: '#3b82f6', fontWeight: 600 }}>{c.new || '∅'}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* DELETED */}
                  {importStats.diff.deleted.length > 0 && (
                    <div>
                      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
                        <h5 style={{ fontSize: 12, fontWeight: 700, color: '#ef4444', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6, margin: 0 }}>
                          <Trash2 size={14} /> Suppressions ({importStats.diff.deleted.length})
                        </h5>
                        <button onClick={() => selectAll('delete', importStats.diff.deleted)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontSize: 11, color: 'var(--accent-light)', fontWeight: 600 }}>Tout sélect./désélect.</button>
                      </div>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 180, overflowY: 'auto' }}>
                        {importStats.diff.deleted.map((item: any, idx: number) => {
                          const key = `delete-${idx}`
                          const sel = selectedActions.has(key)
                          return (
                            <div key={idx} onClick={() => toggleAction(key)} style={{ cursor: 'pointer', fontSize: 12, background: sel ? 'rgba(239,68,68,0.08)' : 'var(--bg-surface)', padding: '8px 12px', borderRadius: 6, border: `1px solid ${sel ? 'rgba(239,68,68,0.3)' : 'var(--border)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'all 0.15s' }}>
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
                                <div style={{ width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border-strong)', background: sel ? '#ef4444' : 'transparent', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
                                  {sel && <Check size={11} color="white" />}
                                </div>
                                <span style={{ fontFamily: 'monospace', fontWeight: 600, color: 'var(--accent-light)', flexShrink: 0 }}>{item.reference || '—'}</span>
                                <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{item.designation}</span>
                              </div>
                              <Badge variant={sel ? 'danger' : 'success'} size="sm">{sel ? 'Supprimer' : 'Garder'}</Badge>
                            </div>
                          )
                        })}
                      </div>
                    </div>
                  )}

                  {/* Unchanged count */}
                  {importStats.diff.unchanged > 0 && (
                    <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0, textAlign: 'center' }}>
                      ✓ {importStats.diff.unchanged.toLocaleString('fr-FR')} produits identiques (aucune action nécessaire)
                    </p>
                  )}
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text-muted)' }}>
                  <CheckCircle size={24} style={{ marginBottom: 8, color: '#10b981' }} />
                  <p style={{ fontSize: 14 }}>Le fichier est identique à la base de données. Aucune action requise.</p>
                </div>
              )}

              {/* Action buttons */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <Button variant="secondary" onClick={() => { setImportStats(null); setImportSourceData(null) }} disabled={importing}>Annuler</Button>
                <Button variant="primary" onClick={handleImportApply} disabled={importing || selectedActions.size === 0} icon={importing ? <Loader2 size={14} style={{ animation: 'spin 1s linear infinite' }} /> : <CheckCircle size={14} />}>
                  {importing ? 'Application…' : `Appliquer (${selectedActions.size} actions)`}
                </Button>
              </div>
            </div>
          )}
        </div>
        <style>{`@keyframes spin { from { transform: rotate(0deg) } to { transform: rotate(360deg) } }`}</style>
      </Drawer>
    </div>
  )
}
