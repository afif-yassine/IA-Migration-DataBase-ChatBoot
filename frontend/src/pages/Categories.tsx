import { useEffect, useState } from 'react'
import { ChevronRight, ChevronDown, Package, FolderOpen, Database, Download, Upload, Plus, Edit2, Trash2, AlertTriangle, CheckCircle, X, Check } from 'lucide-react'
import { 
  getCategoryTree, exportCategories, analyzeCategoryImport, applyCategoryImport,
  createUnivers, updateUnivers, deleteUnivers, getUniversImpact, createUniversBulk,
  createFamille, updateFamille, deleteFamille, getFamilleImpact, createFamillesBulk,
  createSousFamille, updateSousFamille, deleteSousFamille, getSousFamilleImpact, createSousFamillesBulk
} from '../api/categories'
import type { Univers, Famille, SousFamille } from '../types/category'
import { Card } from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import Drawer from '../components/ui/Drawer'

/* ─── Shared UI Helpers ──────────────────────────────────────────── */

const ActionButtons = ({ onEdit, onDelete }: { onEdit: (e: React.MouseEvent) => void, onDelete: (e: React.MouseEvent) => void }) => (
  <div className="cat-actions" style={{ display: 'flex', gap: 4, opacity: 0, transition: 'opacity 0.2s' }}>
    <button onClick={onEdit} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)', padding: 4 }}><Edit2 size={13} /></button>
    <button onClick={onDelete} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--danger)', padding: 4 }}><Trash2 size={13} /></button>
  </div>
)

/* ─── Modals and Forms ───────────────────────────────────────────── */

function Modal({ isOpen, onClose, title, children }: { isOpen: boolean, onClose: () => void, title: string, children: React.ReactNode }) {
  if (!isOpen) return null
  return (
    <div style={{ position: 'fixed', inset: 0, zIndex: 9999, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(0,0,0,0.5)', backdropFilter: 'blur(4px)' }}>
      <div style={{ background: 'var(--bg-surface)', borderRadius: 12, width: '100%', maxWidth: 450, boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 10px 10px -5px rgba(0, 0, 0, 0.04)', border: '1px solid var(--border)' }}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderBottom: '1px solid var(--border-subtle)' }}>
          <h3 style={{ fontSize: 16, fontWeight: 700, margin: 0, color: 'var(--text-primary)' }}>{title}</h3>
          <button onClick={onClose} style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'var(--text-muted)' }}><X size={18} /></button>
        </div>
        <div style={{ padding: 20 }}>{children}</div>
      </div>
    </div>
  )
}

/* ─── Page ─────────────────────────────────────────────────────── */

export default function Categories() {
  const [tree, setTree] = useState<Univers[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  // Accordion state
  const [expandedUnivers, setExpandedUnivers] = useState<Set<number>>(new Set())
  const [expandedFamilles, setExpandedFamilles] = useState<Set<number>>(new Set())

  const toggleUnivers = (id: number) => {
    setExpandedUnivers(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const toggleFamille = (id: number) => {
    setExpandedFamilles(prev => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  // Modals state
  const [editState, setEditState] = useState<{ type: 'univers'|'famille'|'sous_famille', item: any, parentId?: number } | null>(null)
  const [deleteState, setDeleteState] = useState<{ type: 'univers'|'famille'|'sous_famille', id: number, name: string } | null>(null)
  const [impact, setImpact] = useState<any>(null)
  const [impactLoading, setImpactLoading] = useState(false)
  const [importOpen, setImportOpen] = useState(false)

  // Edit form state
  const [nom, setNom] = useState('')
  const [icone, setIcone] = useState('📦')
  const [ordre, setOrdre] = useState(99)
  const [saving, setSaving] = useState(false)

  // Import state
  const [importFile, setImportFile] = useState<File | null>(null)
  const [importStats, setImportStats] = useState<any>(null)
  const [importing, setImporting] = useState(false)
  const [selectedActions, setSelectedActions] = useState<Set<string>>(new Set())

  const toggleAction = (key: string) => {
    setSelectedActions(prev => {
      const next = new Set(prev)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const load = async () => {
    try { setLoading(true); setError(null); setTree(await getCategoryTree()) }
    catch (e: any) { setError(e.message) }
    finally { setLoading(false) }
  }

  useEffect(() => { load() }, [])

  // --- Add/Edit Handlers
  const openEdit = (type: 'univers'|'famille'|'sous_famille', item?: any, parentId?: number) => {
    setEditState({ type, item, parentId })
    setNom(item ? item.nom : '')
    if (type === 'univers') {
      setIcone(item ? item.icone || '📦' : '📦')
      setOrdre(item ? item.ordre || 99 : 99)
    }
  }

  const handleSave = async () => {
    if (!nom.trim() || !editState) return
    setSaving(true)
    try {
      if (editState.item) {
        // Update (single)
        const id = editState.item.id
        if (editState.type === 'univers') await updateUnivers(id, { nom, icone, ordre })
        else if (editState.type === 'famille') await updateFamille(id, { nom })
        else if (editState.type === 'sous_famille') await updateSousFamille(id, { nom })
      } else {
        // Create (bulk)
        const noms = nom.split('\n').map(n => n.trim()).filter(Boolean)
        if (editState.type === 'univers') await createUniversBulk({ noms, icone })
        else if (editState.type === 'famille') await createFamillesBulk({ noms, univers_id: editState.parentId! })
        else if (editState.type === 'sous_famille') await createSousFamillesBulk({ noms, famille_id: editState.parentId! })
      }
      setEditState(null)
      load()
    } catch (e: any) {
      alert(e.message)
    } finally { setSaving(false) }
  }

  const SUGGESTED_ICONS = ['📦', '🔧', '🔨', '⚡', '🏗️', '🧰', '🔩', '🪵', '📐', '🛡️', '⚙️', '🔌', '🪚']

  // --- Delete Handlers
  const openDelete = async (type: 'univers'|'famille'|'sous_famille', id: number, name: string) => {
    setDeleteState({ type, id, name })
    setImpact(null)
    setImpactLoading(true)
    try {
      let imp;
      if (type === 'univers') imp = await getUniversImpact(id)
      else if (type === 'famille') imp = await getFamilleImpact(id)
      else if (type === 'sous_famille') imp = await getSousFamilleImpact(id)
      setImpact(imp)
    } catch (e: any) {
      alert("Erreur lors de l'analyse d'impact: " + e.message)
      setDeleteState(null)
    } finally { setImpactLoading(false) }
  }

  const confirmDelete = async () => {
    if (!deleteState) return
    setSaving(true)
    try {
      if (deleteState.type === 'univers') await deleteUnivers(deleteState.id)
      else if (deleteState.type === 'famille') await deleteFamille(deleteState.id)
      else if (deleteState.type === 'sous_famille') await deleteSousFamille(deleteState.id)
      setDeleteState(null)
      load()
    } catch (e: any) {
      alert(e.message)
    } finally { setSaving(false) }
  }

  // --- Import/Export Handlers
  const handleExport = async () => {
    try { await exportCategories() }
    catch (e: any) { alert("Erreur lors de l'export: " + e.message) }
  }

  const handleImportAnalyze = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files || !e.target.files[0]) return
    const file = e.target.files[0]
    setImportFile(file)
    setImporting(true)
    try {
      const stats = await analyzeCategoryImport(file)
      setImportStats(stats)
      // Initialize all actions as selected
      const initial = new Set<string>()
      const types = ['univers', 'familles', 'sous_familles']
      types.forEach(t => {
        stats.diff[t].added.forEach((a: any) => initial.add(`add-${t}-${a.nom}`))
        stats.diff[t].modified.forEach((m: any) => initial.add(`update-${t}-${m.id}`))
        stats.diff[t].deleted.forEach((d: any) => initial.add(`delete-${t}-${d.id}`))
      })
      setSelectedActions(initial)
    } catch (err: any) {
      alert("Erreur: " + err.message)
      setImportFile(null)
    } finally { setImporting(false) }
  }

  const handleImportConfirm = async () => {
    if (!importStats) return
    setImporting(true)
    try {
      const payload: any = { adds: [], updates: [], deletes: [] }
      const types = ['univers', 'familles', 'sous_familles']
      
      types.forEach(t => {
        // Collect Adds
        importStats.diff[t].added.forEach((a: any) => {
          if (selectedActions.has(`add-${t}-${a.nom}`)) {
            // Find the full data in imported JSON if possible, or use simplified
            // For now, assume simplified 'a' is enough or find it in tree
            // Actually, analyze endpoint could return the full object for adds
            payload.adds.push({ ...a, type: t === 'univers' ? 'univers' : t === 'familles' ? 'famille' : 'sous_famille' })
          }
        })
        // Collect Updates
        importStats.diff[t].modified.forEach((m: any) => {
          if (selectedActions.has(`update-${t}-${m.id}`)) {
            // We need the NEW values from 'changes'. 
            // Better: analyze should return the full NEW object.
            // Let's assume 'm' has been enhanced in analyze to include 'new_data'
            payload.updates.push({ ...m.new_data, id: m.id, type: t === 'univers' ? 'univers' : t === 'familles' ? 'famille' : 'sous_famille' })
          }
        })
        // Collect Deletes
        importStats.diff[t].deleted.forEach((d: any) => {
          if (selectedActions.has(`delete-${t}-${d.id}`)) {
            payload.deletes.push({ id: d.id, type: t === 'univers' ? 'univers' : t === 'familles' ? 'famille' : 'sous_famille' })
          }
        })
      })

      await applyCategoryImport(payload)
      setImportOpen(false)
      setImportStats(null)
      load()
      alert("Synchronisation terminée !")
    } catch (err: any) {
      alert("Erreur: " + err.message)
    } finally { setImporting(false) }
  }

  const totalProducts = tree.reduce((s, u) => s + (u.nb_produits || 0), 0)

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 20, maxWidth: 1000, margin: '0 auto', width: '100%' }}>
      {/* Page Header */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg-surface)', padding: 20, borderRadius: 12, border: '1px solid var(--border)' }}>
        <div>
          <h2 style={{ fontSize: 24, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px', marginBottom: 4 }}>Gestion des Catégories</h2>
          <p style={{ fontSize: 13, color: 'var(--text-secondary)' }}>
            {tree.length} univers — {totalProducts.toLocaleString('fr-FR')} produits au total
          </p>
        </div>
        <div style={{ display: 'flex', gap: 10 }}>
          <Button variant="secondary" icon={<Download size={14} />} onClick={handleExport}>Télécharger JSON</Button>
          <Button variant="secondary" icon={<Upload size={14} />} onClick={() => { setImportOpen(true); setImportFile(null); setImportStats(null) }}>Importer JSON</Button>
          <Button variant="primary" icon={<Plus size={14} />} onClick={() => openEdit('univers')}>Nouvel Univers</Button>
        </div>
      </div>

      <style>{`
        .cat-row:hover .cat-actions { opacity: 1 !important; }
      `}</style>

      {/* Tree View */}
      {loading ? <LoadingState message="Chargement de l'arborescence…" /> :
       error   ? <ErrorState message={error} onRetry={load} /> : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          {tree.map((u) => {
            const isExpandedU = expandedUnivers.has(u.id)
            return (
              <Card key={u.id} padded={false}>
                <div
                  className="cat-row"
                  onClick={() => toggleUnivers(u.id)}
                  style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '16px 20px', borderRadius: isExpandedU ? '12px 12px 0 0' : 12, background: 'var(--bg-surface)', cursor: 'pointer', userSelect: 'none' }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
                    <div style={{ color: 'var(--text-muted)', transition: 'transform 0.2s', transform: isExpandedU ? 'rotate(90deg)' : 'rotate(0)' }}>
                      <ChevronRight size={18} />
                    </div>
                    <span style={{ fontSize: 22, lineHeight: 1 }}>{u.icone}</span>
                    <div>
                      <p style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', margin: 0 }}>{u.nom}</p>
                      <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>Ordre: {u.ordre || 0}</p>
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
                    <div onClick={e => e.stopPropagation()}>
                      <ActionButtons onEdit={() => openEdit('univers', u)} onDelete={() => openDelete('univers', u.id, u.nom)} />
                    </div>
                    <Badge variant="blue"><Package size={10} />{u.nb_produits || 0} produits</Badge>
                  </div>
                </div>

                {/* Familles */}
                {isExpandedU && (
                  <div style={{ padding: '8px 20px 16px 54px', borderTop: '1px solid var(--border-subtle)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {u.familles.map((f) => {
                        const isExpandedF = expandedFamilles.has(f.id)
                        return (
                          <div key={f.id} style={{ display: 'flex', flexDirection: 'column' }}>
                            <div 
                              className="cat-row" 
                              onClick={() => toggleFamille(f.id)}
                              style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '8px 12px', borderRadius: isExpandedF ? '8px 8px 0 0' : 8, background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', cursor: 'pointer', userSelect: 'none' }}
                            >
                              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                <div style={{ color: 'var(--text-muted)', transition: 'transform 0.2s', transform: isExpandedF ? 'rotate(90deg)' : 'rotate(0)' }}>
                                  <ChevronRight size={14} />
                                </div>
                                <FolderOpen size={14} style={{ color: 'var(--accent-light)' }} />
                                <span style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>{f.nom}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                <div onClick={e => e.stopPropagation()}>
                                  <ActionButtons onEdit={() => openEdit('famille', f)} onDelete={() => openDelete('famille', f.id, f.nom)} />
                                </div>
                                <div style={{ display: 'flex', gap: 6 }}>
                                  <Badge variant="cyan">{f.nb_sous_familles || 0} SF</Badge>
                                  <Badge variant="default">{f.nb_produits || 0} prod</Badge>
                                </div>
                              </div>
                            </div>

                            {/* Sous Familles */}
                            {isExpandedF && (
                              <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--border-subtle)', borderTop: 'none', borderRadius: '0 0 8px 8px', padding: '8px 12px', marginBottom: 6 }}>
                                {f.sous_familles && f.sous_familles.length > 0 && (
                                  <div style={{ display: 'flex', flexDirection: 'column', gap: 4, marginLeft: 24, paddingLeft: 12, borderLeft: '2px solid var(--border-subtle)' }}>
                                    {f.sous_familles.map(sf => (
                                      <div key={sf.id} className="cat-row" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 10px', borderRadius: 6, transition: 'background 0.15s' }} onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-surface)'} onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                          <div style={{ width: 4, height: 4, borderRadius: '50%', background: 'var(--text-muted)' }} />
                                          <span style={{ fontSize: 13, color: 'var(--text-secondary)' }}>{sf.nom}</span>
                                        </div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                                          <ActionButtons onEdit={() => openEdit('sous_famille', sf)} onDelete={() => openDelete('sous_famille', sf.id, sf.nom)} />
                                          <span style={{ fontSize: 11, color: 'var(--text-muted)', fontFamily: 'ui-monospace, monospace' }}>{sf.nb_produits || 0} prod</span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                )}
                                {/* Add Sous-Famille Button */}
                                <div style={{ marginLeft: 36, marginTop: 8 }}>
                                  <button onClick={() => openEdit('sous_famille', null, f.id)} style={{ background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4, fontSize: 11, color: 'var(--text-muted)', fontWeight: 500, padding: '4px 8px', borderRadius: 4 }} onMouseEnter={e => e.currentTarget.style.background = 'var(--bg-surface)'} onMouseLeave={e => e.currentTarget.style.background = 'transparent'}>
                                    <Plus size={12} /> Ajouter une sous-famille
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                    {/* Add Famille Button */}
                    <div style={{ marginTop: 8 }}>
                      <Button variant="secondary" size="sm" icon={<Plus size={12} />} onClick={() => openEdit('famille', null, u.id)}>Ajouter une famille</Button>
                    </div>
                  </div>
                )}
              </Card>
            )
          })}
        </div>
      )}

      {/* ─── Modals ─── */}

      {/* 1. Edit/Create Modal */}
      <Modal isOpen={!!editState} onClose={() => setEditState(null)} title={editState?.item ? 'Modifier' : 'Nouveau (Création en lot possible)'}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>
              {editState?.item ? 'Nom' : 'Nom(s) - un par ligne'}
            </label>
            {editState?.item ? (
              <input value={nom} onChange={e => setNom(e.target.value)} placeholder="Nom de la catégorie" style={{ width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', fontSize: 14, color: 'var(--text-primary)', outline: 'none' }} autoFocus />
            ) : (
              <textarea value={nom} onChange={e => setNom(e.target.value)} placeholder="Catégorie 1&#10;Catégorie 2&#10;..." style={{ width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', fontSize: 14, color: 'var(--text-primary)', outline: 'none', resize: 'vertical', minHeight: 80 }} autoFocus />
            )}
          </div>
          {editState?.type === 'univers' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>Icône (Emoji)</label>
                <div style={{ display: 'flex', gap: 8, marginBottom: 8, flexWrap: 'wrap' }}>
                  {SUGGESTED_ICONS.map(ic => (
                    <button key={ic} onClick={() => setIcone(ic)} style={{ background: icone === ic ? 'var(--accent)' : 'var(--bg-surface-2)', border: '1px solid ' + (icone === ic ? 'var(--accent)' : 'var(--border)'), borderRadius: 6, width: 32, height: 32, display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 16, cursor: 'pointer', transition: 'all 0.15s' }}>
                      {ic}
                    </button>
                  ))}
                </div>
                <input value={icone} onChange={e => setIcone(e.target.value)} style={{ width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', fontSize: 14, color: 'var(--text-primary)', outline: 'none' }} placeholder="Ou tapez un emoji" />
              </div>
              {editState?.item && (
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text-secondary)', marginBottom: 6 }}>Ordre (Édition uniquement)</label>
                  <input type="number" value={ordre} onChange={e => setOrdre(Number(e.target.value))} style={{ width: '100%', background: 'var(--bg-elevated)', border: '1px solid var(--border)', borderRadius: 8, padding: '10px 12px', fontSize: 14, color: 'var(--text-primary)', outline: 'none' }} />
                </div>
              )}
            </div>
          )}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
            <Button variant="secondary" onClick={() => setEditState(null)} disabled={saving}>Annuler</Button>
            <Button variant="primary" onClick={handleSave} disabled={saving || !nom.trim()}>{saving ? 'Enregistrement…' : 'Enregistrer'}</Button>
          </div>
        </div>
      </Modal>

      {/* 2. Delete Impact Modal */}
      <Modal isOpen={!!deleteState} onClose={() => setDeleteState(null)} title="Confirmation de suppression">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', gap: 12, background: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.3)', borderRadius: 8, padding: 16 }}>
            <AlertTriangle size={20} color="#ef4444" style={{ flexShrink: 0 }} />
            <div>
              <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Êtes-vous sûr de vouloir supprimer "{deleteState?.name}" ?</p>
              {impactLoading ? (
                <p style={{ fontSize: 13, color: 'var(--text-muted)', margin: 0, display: 'flex', alignItems: 'center', gap: 6 }}><div className="spin" style={{ width: 12, height: 12, border: '2px solid var(--text-muted)', borderTopColor: 'transparent', borderRadius: '50%' }} /> Calcul de l'impact…</p>
              ) : impact ? (
                <div style={{ fontSize: 13, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                  <p style={{ margin: '0 0 8px 0' }}>{impact.message}</p>
                  <ul style={{ margin: 0, paddingLeft: 20, color: 'var(--text-muted)' }}>
                    {impact.familles !== undefined && <li>Familles supprimées: <strong>{impact.familles}</strong></li>}
                    {impact.sous_familles !== undefined && <li>Sous-familles supprimées: <strong>{impact.sous_familles}</strong></li>}
                    {impact.produits !== undefined && <li>Produits orphelins (catégorie = NULL): <strong>{impact.produits}</strong></li>}
                  </ul>
                  <p style={{ margin: '8px 0 0 0', fontWeight: 600, color: '#ef4444' }}>Les produits ne seront pas effacés, mais ils perdront leur classification.</p>
                </div>
              ) : null}
            </div>
          </div>
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="secondary" onClick={() => setDeleteState(null)} disabled={saving}>Annuler</Button>
            <Button variant="danger" onClick={confirmDelete} disabled={saving || impactLoading}>{saving ? 'Suppression…' : 'Supprimer définitivement'}</Button>
          </div>
        </div>
      </Modal>

      {/* 3. Import JSON Drawer */}
      <Drawer isOpen={importOpen} onClose={() => setImportOpen(false)} title="Import de Catégories JSON" width={600}>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
          {!importStats ? (
            <div style={{ border: '2px dashed var(--border-strong)', borderRadius: 12, padding: 40, textAlign: 'center', background: 'var(--bg-elevated)' }}>
              <Database size={32} color="var(--accent-light)" style={{ marginBottom: 12 }} />
              <h3 style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 8 }}>Sélectionnez un fichier JSON</h3>
              <p style={{ fontSize: 13, color: 'var(--text-secondary)', marginBottom: 20, maxWidth: 400, margin: '0 auto 20px auto' }}>
                Vous pouvez uploader un fichier JSON exporté depuis cette plateforme. L'import va fusionner et mettre à jour la structure actuelle.
              </p>
              <input type="file" id="json-upload" accept=".json" style={{ display: 'none' }} onChange={handleImportAnalyze} />
              <Button onClick={() => document.getElementById('json-upload')?.click()} disabled={importing} icon={importing ? undefined : <Upload size={14} />}>
                {importing ? 'Analyse en cours…' : 'Choisir un fichier .json'}
              </Button>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div style={{ display: 'flex', gap: 12, background: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.3)', borderRadius: 8, padding: 16 }}>
                <CheckCircle size={20} color="#10b981" style={{ flexShrink: 0 }} />
                <div>
                  <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)', margin: '0 0 4px 0' }}>Fichier valide et analysé</p>
                  <p style={{ fontSize: 13, color: 'var(--text-secondary)', margin: 0 }}>{importStats.message}</p>
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                <div style={{ background: 'var(--bg-surface-2)', border: '1px solid var(--border)', borderRadius: 8, padding: 16 }}>
                  <h4 style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-muted)', textTransform: 'uppercase', marginBottom: 12 }}>Actuel (Base de données)</h4>
                  <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13, color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <li>Univers: <strong>{importStats.db_stats.univers}</strong></li>
                    <li>Familles: <strong>{importStats.db_stats.familles}</strong></li>
                    <li>Sous-familles: <strong>{importStats.db_stats.sous_familles}</strong></li>
                  </ul>
                </div>
                <div style={{ background: 'var(--bg-elevated)', border: '1px solid var(--accent)', borderRadius: 8, padding: 16 }}>
                  <h4 style={{ fontSize: 12, fontWeight: 700, color: 'var(--accent-light)', textTransform: 'uppercase', marginBottom: 12 }}>Contenu du Fichier Importé</h4>
                  <ul style={{ margin: 0, paddingLeft: 20, fontSize: 13, color: 'var(--text-primary)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <li>Univers: <strong>{importStats.import_stats.univers}</strong></li>
                    <li>Familles: <strong>{importStats.import_stats.familles}</strong></li>
                    <li>Sous-familles: <strong>{importStats.import_stats.sous_familles}</strong></li>
                  </ul>
                </div>
              </div>

              {/* Detailed Diff Report */}
              {(importStats.diff.univers.added.length > 0 || importStats.diff.univers.modified.length > 0 || importStats.diff.univers.deleted.length > 0 ||
                importStats.diff.familles.added.length > 0 || importStats.diff.familles.modified.length > 0 || importStats.diff.familles.deleted.length > 0 ||
                importStats.diff.sous_familles.added.length > 0 || importStats.diff.sous_familles.modified.length > 0 || importStats.diff.sous_familles.deleted.length > 0) ? (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
                  <h4 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', marginBottom: -10 }}>Rapport détaillé des actions</h4>
                  
                  {/* 1. AJOUTS */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <h5 style={{ fontSize: 12, fontWeight: 700, color: '#10b981', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Plus size={14} /> Nouveaux éléments à ajouter
                    </h5>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 150, overflowY: 'auto', paddingRight: 8 }}>
                      {['univers', 'familles', 'sous_familles'].flatMap(t => importStats.diff[t].added.map((item: any) => ({ ...item, t }))).length > 0 ? (
                        ['univers', 'familles', 'sous_familles'].flatMap(t => importStats.diff[t].added.map((item: any) => ({ ...item, t }))).map((item: any, idx: number) => {
                          const key = `add-${item.t}-${item.nom}`
                          const isSelected = selectedActions.has(key)
                          return (
                            <div key={idx} onClick={() => toggleAction(key)} style={{ cursor: 'pointer', fontSize: 12, background: isSelected ? 'rgba(16, 185, 129, 0.08)' : 'var(--bg-surface)', padding: '8px 12px', borderRadius: 6, border: `1px solid ${isSelected ? 'rgba(16, 185, 129, 0.3)' : 'var(--border)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'all 0.2s' }}>
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                <div style={{ width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border-strong)', background: isSelected ? '#10b981' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {isSelected && <Check size={12} color="white" />}
                                </div>
                                <span style={{ opacity: 0.6, fontWeight: 700, textTransform: 'capitalize' }}>[{item.t.replace('s','')}]</span>
                                <span>{item.nom}</span>
                              </div>
                              <Badge variant={isSelected ? 'success' : 'default'} size="sm">{isSelected ? 'Sera ajouté' : 'Ignorer'}</Badge>
                            </div>
                          )
                        })
                      ) : <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>Aucun ajout</p>}
                    </div>
                  </div>

                  {/* 2. MODIFICATIONS */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <h5 style={{ fontSize: 12, fontWeight: 700, color: '#3b82f6', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Edit2 size={14} /> Changements détectés
                    </h5>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 200, overflowY: 'auto', paddingRight: 8 }}>
                      {['univers', 'familles', 'sous_familles'].flatMap(t => importStats.diff[t].modified.map((item: any) => ({ ...item, t }))).length > 0 ? (
                        ['univers', 'familles', 'sous_familles'].flatMap(t => importStats.diff[t].modified.map((item: any) => ({ ...item, t }))).map((item: any, idx: number) => {
                          const key = `update-${item.t}-${item.id}`
                          const isSelected = selectedActions.has(key)
                          return (
                            <div key={idx} onClick={() => toggleAction(key)} style={{ cursor: 'pointer', fontSize: 12, background: isSelected ? 'rgba(59, 130, 246, 0.08)' : 'var(--bg-surface)', padding: '10px 14px', borderRadius: 8, border: `1px solid ${isSelected ? 'rgba(59, 130, 246, 0.3)' : 'var(--border)'}`, transition: 'all 0.2s' }}>
                              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 6, alignItems: 'center' }}>
                                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                  <div style={{ width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border-strong)', background: isSelected ? '#3b82f6' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                    {isSelected && <Check size={12} color="white" />}
                                  </div>
                                  <span style={{ fontWeight: 700, color: 'var(--text-primary)' }}>{item.nom} <span style={{ opacity: 0.5, fontWeight: 400 }}>({item.t.replace('s','')})</span></span>
                                </div>
                                <Badge variant={isSelected ? 'blue' : 'default'} size="sm">{isSelected ? 'Mettre à jour' : 'Garder l\'original'}</Badge>
                              </div>
                              <div style={{ display: 'flex', flexDirection: 'column', gap: 2, paddingLeft: 24 }}>
                                {item.changes.map((c: string, cIdx: number) => (
                                  <div key={cIdx} style={{ color: 'var(--text-secondary)', fontSize: 11, opacity: isSelected ? 1 : 0.5 }}>• {c}</div>
                                ))}
                              </div>
                            </div>
                          )
                        })
                      ) : <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>Aucun changement</p>}
                    </div>
                  </div>

                  {/* 3. SUPPRESSIONS */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                    <h5 style={{ fontSize: 12, fontWeight: 700, color: '#ef4444', textTransform: 'uppercase', display: 'flex', alignItems: 'center', gap: 6 }}>
                      <Trash2 size={14} /> Éléments supprimés du fichier
                    </h5>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 150, overflowY: 'auto', paddingRight: 8 }}>
                      {['univers', 'familles', 'sous_familles'].flatMap(t => importStats.diff[t].deleted.map((item: any) => ({ ...item, t }))).length > 0 ? (
                        ['univers', 'familles', 'sous_familles'].flatMap(t => importStats.diff[t].deleted.map((item: any) => ({ ...item, t }))).map((item: any, idx: number) => {
                          const key = `delete-${item.t}-${item.id}`
                          const isSelected = selectedActions.has(key)
                          return (
                            <div key={idx} onClick={() => toggleAction(key)} style={{ cursor: 'pointer', fontSize: 12, background: isSelected ? 'rgba(239, 68, 68, 0.08)' : 'var(--bg-surface)', padding: '10px 14px', borderRadius: 8, border: `1px solid ${isSelected ? 'rgba(239, 68, 68, 0.3)' : 'var(--border)'}`, display: 'flex', justifyContent: 'space-between', alignItems: 'center', transition: 'all 0.2s' }}>
                              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                                <div style={{ width: 16, height: 16, borderRadius: 4, border: '1px solid var(--border-strong)', background: isSelected ? '#ef4444' : 'white', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                                  {isSelected && <Check size={12} color="white" />}
                                </div>
                                <span style={{ opacity: 0.6, fontWeight: 700, textTransform: 'capitalize' }}>[{item.t.replace('s','')}]</span>
                                <span>{item.nom}</span>
                              </div>
                              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                                {item.nb_produits > 0 && isSelected && (
                                  <Badge variant="danger" size="sm">Attention: {item.nb_produits} prod affectés</Badge>
                                )}
                                <Badge variant={isSelected ? 'danger' : 'success'} size="sm">{isSelected ? 'Supprimer' : 'Garder en base'}</Badge>
                              </div>
                            </div>
                          )
                        })
                      ) : <p style={{ fontSize: 12, color: 'var(--text-muted)', margin: 0 }}>Aucune suppression détectée</p>}
                    </div>
                  </div>
                </div>
              ) : (
                <div style={{ textAlign: 'center', padding: '20px 0', color: 'var(--text-muted)' }}>
                  <CheckCircle size={24} style={{ marginBottom: 8, color: '#10b981' }} />
                  <p style={{ fontSize: 14 }}>Le fichier est identique à la base de données. Aucune action requise.</p>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 8 }}>
                <Button variant="secondary" onClick={() => { setImportStats(null); setImportFile(null) }} disabled={importing}>Annuler</Button>
                <Button variant="primary" onClick={handleImportConfirm} disabled={importing} icon={importing ? undefined : <CheckCircle size={14} />}>
                  {importing ? 'Synchronisation…' : 'Appliquer les actions sélectionnées'}
                </Button>
              </div>
            </div>
          )}
        </div>
      </Drawer>
    </div>
  )
}
