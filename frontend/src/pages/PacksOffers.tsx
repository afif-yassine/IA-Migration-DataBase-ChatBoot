import { useEffect, useState } from 'react'
import { Gift, Plus, Package, Percent, Calendar, Trash2, Pencil } from 'lucide-react'
import { getPacks, deletePack } from '../api/packs'
import type { Pack } from '../types/pack'
import { Card } from '../components/ui/Card'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import EmptyState from '../components/ui/EmptyState'
import Drawer from '../components/ui/Drawer'
import PackForm from '../components/packs/PackForm'

export default function PacksOffers() {
  const [packs, setPacks] = useState<Pack[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  
  const [drawerOpen, setDrawerOpen] = useState(false)
  const [selectedPack, setSelectedPack] = useState<Pack | null>(null)

  const load = async () => {
    try { setLoading(true); setError(null); setPacks(await getPacks()) }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  const handleDelete = async (p: Pack) => {
    if (!confirm(`Supprimer le pack "${p.name}" ?\nLes produits contenus ne seront pas supprimés.`)) return
    try { await deletePack(p.id); load() }
    catch (e: any) { alert(e.message) }
  }

  const openDrawer = (p?: Pack) => {
    setSelectedPack(p || null)
    setDrawerOpen(true)
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1200 }}>
      {/* Header Area */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
        <div>
          <h2 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px' }}>Packs & Offres</h2>
          <p style={{ fontSize: 13, color: 'var(--text-muted)', marginTop: 2 }}>Créez des offres groupées par fournisseur avec remise</p>
        </div>
        <Button variant="primary" icon={<Plus size={14} />} onClick={() => openDrawer()}>Créer un pack</Button>
      </div>

      {loading ? <LoadingState message="Chargement des packs…" /> :
       error   ? <ErrorState message={error} onRetry={load} /> :
       packs.length === 0 ? <EmptyState icon={Gift} title="Aucun pack" description="Créez votre première offre groupée." action={<Button onClick={() => openDrawer()}>Créer un pack</Button>} /> : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(340px, 1fr))', gap: 16 }}>
          {packs.map(p => (
            <Card key={p.id} padded>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 16 }}>
                <div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 6 }}>
                    <h3 style={{ fontSize: 18, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.3px' }}>{p.name}</h3>
                    {p.active === 1 ? <Badge variant="green">Actif</Badge> : <Badge variant="default">Inactif</Badge>}
                  </div>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>{p.fournisseur_nom}</p>
                </div>
                <div style={{ background: 'var(--bg-elevated)', padding: '6px 10px', borderRadius: 8, border: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 6, boxShadow: '0 2px 8px rgba(0,0,0,0.2)' }}>
                  <Percent size={14} style={{ color: 'var(--accent)' }} />
                  <span style={{ fontSize: 14, fontWeight: 800, color: 'var(--text-primary)' }}>{p.reduction}%</span>
                </div>
              </div>
              
              {p.description && <p style={{ fontSize: 14, color: 'var(--text-secondary)', marginBottom: 20, lineHeight: 1.5 }}>{p.description}</p>}
              
              <div style={{ display: 'flex', alignItems: 'center', gap: 20, padding: '16px 0', borderTop: '1px solid var(--border)', borderBottom: '1px solid var(--border)', marginBottom: 16 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <Package size={16} style={{ color: 'var(--text-muted)' }} />
                  <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-secondary)' }}>{p.item_count} {p.item_count === 1 ? 'produit' : 'produits'}</span>
                </div>
                {(p.start_date || p.end_date) && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Calendar size={16} style={{ color: 'var(--text-muted)' }} />
                    <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{p.start_date || '...'} au {p.end_date || '...'}</span>
                  </div>
                )}
              </div>

              <div style={{ display: 'flex', gap: 12 }}>
                <Button size="md" variant="secondary" icon={<Pencil size={14} />} onClick={() => openDrawer(p)} style={{ flex: 1, justifyContent: 'center' }}>Modifier</Button>
                <Button size="md" variant="danger" icon={<Trash2 size={14} />} onClick={() => handleDelete(p)} style={{ flex: 1, justifyContent: 'center' }}>Supprimer</Button>
              </div>
            </Card>
          ))}
        </div>
      )}

      {/* Drawer */}
      <Drawer
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        title={selectedPack ? `Modifier: ${selectedPack.name}` : 'Nouveau Pack'}
        width={600}
      >
        <PackForm 
          pack={selectedPack} 
          onSave={() => { setDrawerOpen(false); load() }} 
          onCancel={() => setDrawerOpen(false)} 
        />
      </Drawer>
    </div>
  )
}
