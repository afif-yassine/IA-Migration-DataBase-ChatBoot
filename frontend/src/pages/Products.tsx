import { useEffect, useState, useCallback } from 'react'
import { Search, Package, Image as ImageIcon, Link as LinkIcon, Plus, Filter } from 'lucide-react'
import { getProducts } from '../api/products'
import type { Product, ProductFilters } from '../types/product'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import EmptyState from '../components/ui/EmptyState'
import Drawer from '../components/ui/Drawer'
import ProductForm from '../components/products/ProductForm'
import { formatCurrency } from '../lib/utils'

const PER_PAGE = 50

/* ─── Modern Data Grid Helpers ────────────────────────────────────────────── */
function Th({ children, active, onClick }: { children: React.ReactNode; active?: boolean; onClick?: () => void }) {
  return (
    <th
      onClick={onClick}
      style={{
        textAlign: 'left', padding: '12px 16px', fontSize: 11, fontWeight: 700,
        color: active ? 'var(--accent-light)' : 'var(--text-muted)',
        textTransform: 'uppercase', letterSpacing: '0.5px',
        borderBottom: '1px solid var(--border-strong)', background: 'var(--bg-surface-2)',
        cursor: onClick ? 'pointer' : 'default', userSelect: 'none',
      }}
    >
      {children}
    </th>
  )
}

function Td({ children, mono = false, color, bold = false }: { children: React.ReactNode; mono?: boolean; color?: string; bold?: boolean }) {
  return (
    <td style={{
      padding: '14px 16px', fontSize: 13, fontWeight: bold ? 600 : 400,
      color: color ?? 'var(--text-secondary)',
      fontFamily: mono ? 'ui-monospace, monospace' : undefined,
      borderBottom: '1px solid var(--border-subtle)', verticalAlign: 'middle',
    }}>
      {children}
    </td>
  )
}

export default function Products() {
  const [products, setProducts] = useState<Product[]>([])
  const [total, setTotal] = useState(0)
  const [totalPages, setTotalPages] = useState(1)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  
  const [filters, setFilters] = useState<ProductFilters>({ page: 1, per_page: PER_PAGE, sort_by: 'reference', sort_dir: 'asc' })
  const [searchInput, setSearchInput] = useState('')

  // Drawer state
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null)

  const load = useCallback(async (f: ProductFilters) => {
    try { setLoading(true); setError(null); const res = await getProducts(f); setProducts(res.produits); setTotal(res.total); setTotalPages(res.total_pages) }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }, [])

  useEffect(() => { load(filters) }, [filters, load])

  const applySearch = () => setFilters((f) => ({ ...f, search: searchInput, page: 1 }))

  const openDrawer = (p?: Product) => {
    setSelectedProduct(p || null)
    setDrawerOpen(true)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      {/* ── Header Area ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 24 }}>
        <div>
          <h2 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px' }}>Catalogue Produits</h2>
          <p style={{ fontSize: 13, color: 'var(--accent-light)', fontWeight: 500 }}>{total.toLocaleString('fr-FR')} références actives</p>
        </div>
        <div style={{ display: 'flex', gap: 12 }}>
          <Button variant="secondary" icon={<Filter size={14} />} disabled title="Bientôt disponible">Filtres avancés</Button>
          <Button variant="primary" icon={<Plus size={14} />} onClick={() => openDrawer()}>Ajouter un produit</Button>
        </div>
      </div>

      {/* ── Search Bar ── */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 24, background: 'var(--bg-surface)', padding: 16, borderRadius: 16, border: '1px solid var(--border)' }}>
        <div style={{ position: 'relative', flex: 1 }}>
          <Search size={16} style={{ position: 'absolute', left: 16, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }} />
          <input
            value={searchInput} onChange={(e) => setSearchInput(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && applySearch()}
            placeholder="Rechercher par référence, désignation ou EAN..."
            style={{ width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderRadius: 10, fontSize: 14, color: 'var(--text-primary)', padding: '12px 16px 12px 42px', outline: 'none' }}
            onFocus={e => e.currentTarget.style.borderColor = 'var(--accent)'} onBlur={e => e.currentTarget.style.borderColor = 'var(--border-subtle)'}
          />
        </div>
        <Button variant="primary" onClick={applySearch}>Rechercher</Button>
      </div>

      {/* ── Data Grid ── */}
      <div style={{ flex: 1, background: 'var(--bg-surface)', borderRadius: 16, border: '1px solid var(--border)', overflow: 'hidden', display: 'flex', flexDirection: 'column' }}>
        {loading ? <LoadingState message="Chargement des références…" /> :
         error   ? <ErrorState message={error} onRetry={() => load(filters)} /> :
         products.length === 0 ? <EmptyState icon={Package} title="Aucun résultat" description="Essayez de modifier vos critères de recherche." /> : (
          <div style={{ overflowX: 'auto', flex: 1 }}>
            <table style={{ width: '100%', borderCollapse: 'collapse' }}>
              <thead>
                <tr>
                  <Th>Référence</Th>
                  <Th>Désignation</Th>
                  <Th>Catégorisation</Th>
                  <Th>Base</Th>
                  <Th>Remise</Th>
                  <Th>Prix Net</Th>
                  <Th>Statut</Th>
                </tr>
              </thead>
              <tbody>
                {products.map(p => (
                  <tr
                    key={p.id}
                    onClick={() => openDrawer(p)}
                    style={{ transition: 'background 0.2s', cursor: 'pointer' }}
                    onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-elevated)'}
                    onMouseLeave={e => e.currentTarget.style.background = 'transparent'}
                  >
                    <Td mono color="var(--accent-light)">
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        {p.has_image === 1 ? <ImageIcon size={14} style={{ color: 'var(--text-muted)' }} /> : <div style={{ width: 14 }} />}
                        {p.reference}
                      </div>
                    </Td>
                    <Td color="var(--text-primary)" bold>
                      <span style={{ display: 'block', maxWidth: 350, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.designation}</span>
                    </Td>
                    <Td>
                      <Badge variant="default">{p.fournisseur_nom ?? '—'}</Badge> <span style={{ color: 'var(--border-strong)' }}>/</span> {p.sous_famille_nom ?? '—'}
                    </Td>
                    <Td>{formatCurrency(p.tarif)}</Td>
                    <Td color="#fbbf24">{p.reduction}%</Td>
                    <Td color="#10b981" bold>{formatCurrency(p.prix_remise)}</Td>
                    <Td>
                      {p.alias_count > 0 ? <Badge variant="purple"><LinkIcon size={10} /> Lié ({p.alias_count})</Badge> : <Badge variant="green">Actif</Badge>}
                    </Td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {!loading && !error && totalPages > 1 && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 24px', background: 'var(--bg-surface-2)', borderTop: '1px solid var(--border)' }}>
            <p style={{ fontSize: 13, color: 'var(--text-muted)', fontWeight: 500 }}>
              Page {filters.page} sur {totalPages}
            </p>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button size="sm" variant="secondary" disabled={(filters.page ?? 1) <= 1} onClick={() => setFilters(f => ({ ...f, page: (f.page ?? 1) - 1 }))}>Précédent</Button>
              <Button size="sm" variant="secondary" disabled={(filters.page ?? 1) >= totalPages} onClick={() => setFilters(f => ({ ...f, page: (f.page ?? 1) + 1 }))}>Suivant</Button>
            </div>
          </div>
        )}
      </div>

      {/* ── Drawer ── */}
      <Drawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={selectedProduct ? selectedProduct.reference : 'Nouveau produit'}
        width={700}
      >
        <ProductForm
          product={selectedProduct}
          onSave={() => { setDrawerOpen(false); load(filters) }}
          onCancel={() => setDrawerOpen(false)}
        />
      </Drawer>
    </div>
  )
}
