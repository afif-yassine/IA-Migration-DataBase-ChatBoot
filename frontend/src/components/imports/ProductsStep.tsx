import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  RefreshCw,
  Search,
  CheckCircle2,
  Eye,
  EyeOff,
  AlertTriangle,
  Layers,
  X,
} from 'lucide-react'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import {
  bulkProductAction,
  createCustomField,
  deleteCustomField,
  getStagingProducts,
  listCustomFields,
  listProductSheets,
  patchStagingProduct,
  runStructureProducts,
  validateStagingProducts,
} from '../../api/importWizard'
import type { CustomField } from '../../types/importWizard'
import AISuggestButton from './AISuggestButton'
import type {
  ProductsResponse,
  StagingProduct,
  StagingProductStatus,
} from '../../types/importWizard'

interface Props {
  sessionId: string
  onUpdated: (r: ProductsResponse) => void
  onNext: () => void
}

const STATUS_TONE: Record<StagingProductStatus, 'cyan' | 'blue' | 'amber' | 'red' | 'default' | 'green'> = {
  new: 'cyan',
  update: 'blue',
  conflict: 'red',
  incomplete: 'amber',
  ignored: 'default',
  validated: 'green',
}

const STATUS_LABEL: Record<StagingProductStatus, string> = {
  new: 'Nouveau',
  update: 'Mise à jour',
  conflict: 'Conflit',
  incomplete: 'Incomplet',
  ignored: 'Ignoré',
  validated: 'Validé',
}

const FILTERS: { key: 'all' | StagingProductStatus; label: string }[] = [
  { key: 'all', label: 'Tous' },
  { key: 'new', label: 'Nouveaux' },
  { key: 'update', label: 'À mettre à jour' },
  { key: 'conflict', label: 'Conflits' },
  { key: 'incomplete', label: 'Incomplets' },
  { key: 'ignored', label: 'Ignorés' },
]

const PAGE_SIZE = 50

function fmt(v: any): string {
  if (v === null || v === undefined || v === '') return '—'
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2)
  return String(v)
}

export default function ProductsStep({ sessionId, onUpdated, onNext }: Props) {
  const [data, setData] = useState<ProductsResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | StagingProductStatus>('all')
  const [sheetFilter, setSheetFilter] = useState<string>('')
  const [search, setSearch] = useState('')
  const [page, setPage] = useState(1)
  const [selected, setSelected] = useState<Set<number>>(new Set())
  const [structuring, setStructuring] = useState(false)
  const [sheetChips, setSheetChips] = useState<
    { sheet: string | null; count: number; incomplete: number; conflict: number }[]
  >([])
  const [customFields, setCustomFields] = useState<CustomField[]>([])
  const [showAddColumn, setShowAddColumn] = useState(false)
  const [newColLabel, setNewColLabel] = useState('')
  const [newColType, setNewColType] = useState<'text' | 'number' | 'integer'>('text')

  const reloadCustomFields = async () => {
    try {
      const r = await listCustomFields(sessionId)
      setCustomFields(r.fields)
    } catch {
      // ignore — non-blocking
    }
  }

  useEffect(() => {
    reloadCustomFields()
  }, [sessionId])

  const slugify = (s: string): string => {
    return s
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 40)
  }

  const submitNewColumn = async () => {
    if (!newColLabel.trim()) return
    const key = slugify(newColLabel)
    if (!key) {
      setError("Nom de colonne invalide")
      return
    }
    try {
      setBusy(true)
      await createCustomField(sessionId, {
        field_key: key,
        label: newColLabel.trim(),
        field_type: newColType,
      })
      await reloadCustomFields()
      setShowAddColumn(false)
      setNewColLabel('')
      setNewColType('text')
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const removeColumn = async (cf: CustomField) => {
    if (!confirm(`Supprimer la colonne « ${cf.label} » et toutes ses valeurs ?`)) return
    try {
      setBusy(true)
      await deleteCustomField(sessionId, cf.id)
      await reloadCustomFields()
      await load({ status: filter, q: search, sheet: sheetFilter, page })
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const load = async (opts?: { status?: string; q?: string; sheet?: string; page?: number }) => {
    try {
      setBusy(true)
      setError(null)
      const r = await getStagingProducts(sessionId, {
        status: opts?.status === 'all' ? undefined : opts?.status,
        q: opts?.q || undefined,
        sheet: opts?.sheet || undefined,
        page: opts?.page ?? page,
        page_size: PAGE_SIZE,
      })
      setData(r)
      onUpdated(r)
      // Refresh sheet chip list (cheap query)
      try {
        const sh = await listProductSheets(sessionId)
        setSheetChips(sh.sheets)
      } catch {
        // ignore — chips are nice-to-have
      }
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  useEffect(() => {
    // Initial load: if no products yet, trigger structuration
    ;(async () => {
      try {
        setBusy(true)
        const r = await getStagingProducts(sessionId, { page: 1, page_size: PAGE_SIZE })
        if (r.summary.total === 0) {
          setStructuring(true)
          const r2 = await runStructureProducts(sessionId)
          setData(r2)
          onUpdated(r2)
        } else {
          setData(r)
          onUpdated(r)
        }
      } catch (e: any) {
        setError(e.message)
      } finally {
        setBusy(false)
        setStructuring(false)
      }
    })()
  }, [sessionId])

  const restructure = async () => {
    try {
      setStructuring(true)
      setError(null)
      const r = await runStructureProducts(sessionId)
      setData(r)
      onUpdated(r)
      setSelected(new Set())
      setPage(1)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setStructuring(false)
    }
  }

  const onFilterClick = (k: 'all' | StagingProductStatus) => {
    setFilter(k)
    setPage(1)
    load({ status: k, q: search, sheet: sheetFilter, page: 1 })
  }

  const onSheetClick = (sheet: string) => {
    const next = sheet === sheetFilter ? '' : sheet
    setSheetFilter(next)
    setPage(1)
    load({ status: filter, q: search, sheet: next, page: 1 })
  }

  const onSearch = () => {
    setPage(1)
    load({ status: filter, q: search, sheet: sheetFilter, page: 1 })
  }

  const onPage = (p: number) => {
    setPage(p)
    load({ status: filter, q: search, sheet: sheetFilter, page: p })
  }

  const toggleSelected = (id: number) => {
    setSelected((s) => {
      const n = new Set(s)
      n.has(id) ? n.delete(id) : n.add(id)
      return n
    })
  }

  const toggleAll = () => {
    if (!data) return
    if (selected.size === data.products.length) setSelected(new Set())
    else setSelected(new Set(data.products.map((p) => p.id)))
  }

  // ── Inline edit state ───────────────────────────────────────────
  const [editing, setEditing] = useState<{
    id: number
    field: string                            // designation | reference | ean | tarif | reduction | conditionnement | notes | source_categorie | extra:<key>
    type?: 'text' | 'number' | 'integer'
  } | null>(null)
  const [editDraft, setEditDraft] = useState('')

  const startEdit = (
    p: StagingProduct,
    field: string,
    type: 'text' | 'number' | 'integer' = 'text',
  ) => {
    setEditing({ id: p.id, field, type })
    let v: any
    if (field.startsWith('extra:')) {
      const k = field.slice('extra:'.length)
      v = (p.extra_fields as any)?.[k]
    } else {
      v = (p as any)[field]
    }
    setEditDraft(v === null || v === undefined ? '' : String(v))
  }

  const cancelEdit = () => {
    setEditing(null)
    setEditDraft('')
  }

  const saveEdit = async () => {
    if (!editing) return
    const draft = editDraft.trim()
    const coerce = () => {
      if (draft === '') return null
      if (editing.type === 'number') {
        const n = parseFloat(draft.replace(',', '.'))
        return Number.isFinite(n) ? n : null
      }
      if (editing.type === 'integer') {
        const n = parseInt(draft, 10)
        return Number.isFinite(n) ? n : null
      }
      return draft
    }
    try {
      setBusy(true)
      let patch: Partial<StagingProduct> = {}
      if (editing.field.startsWith('extra:')) {
        const key = editing.field.slice('extra:'.length)
        patch = { extra_fields: { [key]: coerce() } } as any
      } else {
        ;(patch as any)[editing.field] = coerce()
      }
      // If we just set a non-empty designation on an incomplete row,
      // promote it to 'new' on the server side via the same call.
      if (editing.field === 'designation' && draft) {
        const cur = data?.products.find((p) => p.id === editing.id)
        if (cur?.status === 'incomplete') {
          ;(patch as any).status = 'new'
        }
      }
      await patchStagingProduct(sessionId, editing.id, patch)
      cancelEdit()
      await load({ status: filter, q: search, sheet: sheetFilter, page })
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const bulk = async (action: 'ignore' | 'validate' | 'unignore') => {
    if (selected.size === 0) return
    try {
      setBusy(true)
      const r = await bulkProductAction(sessionId, [...selected], action)
      setData(r)
      onUpdated(r)
      setSelected(new Set())
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const editStatus = async (p: StagingProduct, status: StagingProductStatus) => {
    try {
      setBusy(true)
      await patchStagingProduct(sessionId, p.id, { status })
      await load({ status: filter, q: search, page })
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const submitValidate = async () => {
    try {
      setBusy(true)
      setError(null)
      const r = await validateStagingProducts(sessionId)
      setData(r)
      onUpdated(r)
      onNext()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const totalPages = useMemo(
    () => Math.max(1, Math.ceil((data?.total ?? 0) / PAGE_SIZE)),
    [data?.total],
  )

  if (structuring && !data) {
    return (
      <div
        style={{
          padding: 32,
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          textAlign: 'center',
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)', marginBottom: 4 }}>
          Structuration des produits…
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
          Lecture du fichier, normalisation et détection des doublons en cours.
        </div>
      </div>
    )
  }

  if (!data) {
    return (
      <div
        style={{
          padding: 28,
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          textAlign: 'center',
          fontSize: 12.5,
          color: 'var(--text-muted)',
        }}
      >
        {error ?? 'Chargement…'}
      </div>
    )
  }

  const { summary } = data
  const blocking = summary.incomplete + summary.conflict
  const canValidate = summary.total > 0 && blocking === 0

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Stats banner */}
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          padding: '12px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 18,
          flexWrap: 'wrap',
        }}
      >
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
            Produits stagés — {summary.total} ligne(s)
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Aucune écriture en base de production. Les conflits et incomplets bloquent la validation.
          </div>
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 16, alignItems: 'center' }}>
          <Stat n={summary.new} label="nouveaux" tone="cyan" />
          <Stat n={summary.update} label="mises à jour" tone="blue" />
          <Stat n={summary.conflict} label="conflits" tone="red" />
          <Stat n={summary.incomplete} label="incomplets" tone="amber" />
          <Stat n={summary.ignored} label="ignorés" tone="default" />
          <Stat n={summary.validated} label="validés" tone="green" />
        </div>

        <AISuggestButton
          sessionId={sessionId}
          target="products"
          statusFilter={filter === 'all' ? undefined : filter}
          sheet={sheetFilter || undefined}
          label={
            sheetFilter
              ? `Suggestions IA (${sheetFilter})`
              : 'Suggestions IA'
          }
          onActionApplied={() => load({ status: filter, q: search, sheet: sheetFilter, page })}
        />
        <Button
          variant="ghost"
          size="sm"
          onClick={() => setShowAddColumn(true)}
          title="Ajouter une colonne personnalisée"
        >
          + Ajouter colonne
        </Button>
        <Button
          variant="secondary"
          size="sm"
          icon={<RefreshCw size={12} />}
          loading={structuring}
          onClick={restructure}
          title="Re-lit le fichier et reconstruit le staging"
        >
          Restructurer
        </Button>
      </div>

      {error && (
        <div
          style={{
            background: 'rgba(239,68,68,0.10)',
            border: '1px solid rgba(239,68,68,0.25)',
            color: '#fca5a5',
            padding: '8px 12px',
            borderRadius: 8,
            fontSize: 12,
          }}
        >
          {error}
        </div>
      )}

      {/* Sheet filter chips */}
      {sheetChips.length > 1 && (
        <div
          style={{
            display: 'flex',
            gap: 6,
            alignItems: 'center',
            flexWrap: 'wrap',
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 9,
            padding: '8px 10px',
          }}
        >
          <span
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              color: 'var(--text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              marginRight: 4,
            }}
          >
            Feuilles
          </span>
          <button
            onClick={() => onSheetClick('')}
            style={{
              padding: '3px 9px',
              borderRadius: 6,
              fontSize: 11.5,
              cursor: 'pointer',
              border: '1px solid',
              borderColor: !sheetFilter ? 'rgba(34,211,238,0.45)' : 'var(--border)',
              background: !sheetFilter ? 'rgba(34,211,238,0.10)' : 'transparent',
              color: !sheetFilter ? '#67e8f9' : 'var(--text-secondary)',
            }}
          >
            Toutes
          </button>
          {sheetChips.map((s) => {
            const name = s.sheet || '—'
            const active = sheetFilter === s.sheet
            const hasIssues = s.incomplete + s.conflict > 0
            return (
              <button
                key={name}
                onClick={() => onSheetClick(s.sheet || '')}
                title={
                  hasIssues
                    ? `${s.count} produits · ${s.incomplete} incomplets · ${s.conflict} conflits`
                    : `${s.count} produits`
                }
                style={{
                  padding: '3px 9px',
                  borderRadius: 6,
                  fontSize: 11.5,
                  cursor: 'pointer',
                  border: '1px solid',
                  borderColor: active ? 'rgba(34,211,238,0.45)' : 'var(--border)',
                  background: active ? 'rgba(34,211,238,0.10)' : 'transparent',
                  color: active ? '#67e8f9' : 'var(--text-secondary)',
                  display: 'inline-flex',
                  gap: 5,
                  alignItems: 'center',
                }}
              >
                <span>{name}</span>
                <span
                  style={{
                    fontSize: 10,
                    color: hasIssues ? '#fbbf24' : 'var(--text-muted)',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {s.count}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* Filters + search */}
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
          {FILTERS.map((f) => {
            const count = f.key === 'all' ? summary.total : summary[f.key]
            return (
              <button
                key={f.key}
                onClick={() => onFilterClick(f.key)}
                style={{
                  padding: '4px 10px',
                  borderRadius: 6,
                  fontSize: 11.5,
                  cursor: 'pointer',
                  border: '1px solid',
                  borderColor: filter === f.key ? 'rgba(59,130,246,0.45)' : 'var(--border)',
                  background: filter === f.key ? 'rgba(59,130,246,0.10)' : 'transparent',
                  color: filter === f.key ? '#93c5fd' : 'var(--text-secondary)',
                }}
              >
                {f.label} ({count})
              </button>
            )
          })}
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6, alignItems: 'center' }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border)',
              borderRadius: 7,
              padding: '4px 8px',
            }}
          >
            <Search size={12} color="var(--text-muted)" />
            <input
              placeholder="Référence, désignation, EAN…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && onSearch()}
              style={{
                background: 'transparent',
                border: 'none',
                color: 'var(--text-primary)',
                fontSize: 12,
                outline: 'none',
                width: 220,
              }}
            />
          </div>
          <Button variant="ghost" size="sm" onClick={onSearch} disabled={busy}>
            Rechercher
          </Button>
        </div>
      </div>

      {/* Bulk action bar */}
      {selected.size > 0 && (
        <div
          style={{
            background: 'rgba(59,130,246,0.08)',
            border: '1px solid rgba(59,130,246,0.30)',
            borderRadius: 8,
            padding: '8px 12px',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            fontSize: 12,
            color: 'var(--text-primary)',
          }}
        >
          <Layers size={13} color="#93c5fd" />
          <strong>{selected.size}</strong> produit(s) sélectionné(s)
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
            <Button variant="secondary" size="xs" icon={<CheckCircle2 size={11} />} onClick={() => bulk('validate')} loading={busy}>
              Valider
            </Button>
            <Button variant="ghost" size="xs" icon={<EyeOff size={11} />} onClick={() => bulk('ignore')} loading={busy}>
              Ignorer
            </Button>
            <Button variant="ghost" size="xs" icon={<Eye size={11} />} onClick={() => bulk('unignore')} loading={busy}>
              Réactiver
            </Button>
          </div>
        </div>
      )}

      {/* Table */}
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          overflow: 'hidden',
        }}
      >
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', fontSize: 12.5, borderCollapse: 'collapse', color: 'var(--text-primary)' }}>
            <thead>
              <tr style={{ background: 'var(--bg-elevated)' }}>
                <th style={{ ...th, width: 32 }}>
                  <input
                    type="checkbox"
                    checked={data.products.length > 0 && selected.size === data.products.length}
                    onChange={toggleAll}
                  />
                </th>
                <th style={th}>Statut</th>
                <th style={th}>Feuille</th>
                <th style={th}>Référence</th>
                <th style={th}>Désignation</th>
                <th style={th}>Catégorie</th>
                <th style={th}>Tarif</th>
                <th style={th}>Remise</th>
                <th style={th}>Prix remisé</th>
                <th style={th}>EAN</th>
                {customFields.map((cf) => (
                  <th key={cf.id} style={th} title={`Colonne custom: ${cf.field_key}`}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      {cf.label}
                      <button
                        onClick={() => removeColumn(cf)}
                        title="Supprimer cette colonne"
                        style={{
                          background: 'transparent',
                          border: 'none',
                          color: 'var(--text-muted)',
                          cursor: 'pointer',
                          padding: 0,
                          lineHeight: 1,
                        }}
                      >
                        <X size={9} />
                      </button>
                    </span>
                  </th>
                ))}
                <th style={th}>Match / Issues</th>
                <th style={{ ...th, width: 60 }}></th>
              </tr>
            </thead>
            <tbody>
              {data.products.length === 0 ? (
                <tr>
                  <td colSpan={12 + customFields.length} style={{ padding: 24, textAlign: 'center', color: 'var(--text-muted)' }}>
                    Aucun produit ne correspond à ce filtre.
                  </td>
                </tr>
              ) : (
                data.products.map((p) => (
                  <tr key={p.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={td}>
                      <input
                        type="checkbox"
                        checked={selected.has(p.id)}
                        onChange={() => toggleSelected(p.id)}
                      />
                    </td>
                    <td style={td}>
                      <Badge variant={STATUS_TONE[p.status]}>{STATUS_LABEL[p.status]}</Badge>
                    </td>
                    <td style={{ ...td, fontSize: 11, color: 'var(--text-muted)' }}>
                      {p.source_sheet ? (
                        <span
                          onClick={() => onSheetClick(p.source_sheet || '')}
                          title={`Filtrer par « ${p.source_sheet} »`}
                          style={{
                            cursor: 'pointer',
                            padding: '2px 6px',
                            borderRadius: 4,
                            background: 'var(--bg-elevated)',
                            border: '1px solid var(--border)',
                            color: 'var(--text-secondary)',
                            whiteSpace: 'nowrap',
                            display: 'inline-block',
                            maxWidth: 130,
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {p.source_sheet}
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
                    <td style={{ ...td, fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                      {editing?.id === p.id && editing.field === 'reference' ? (
                        <InlineEditInput
                          value={editDraft}
                          onChange={setEditDraft}
                          onSave={saveEdit}
                          onCancel={cancelEdit}
                          busy={busy}
                          monospace
                        />
                      ) : (
                        <span
                          onClick={() => startEdit(p, 'reference')}
                          title="Cliquer pour éditer"
                          style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 4 }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          {fmt(p.reference)}
                        </span>
                      )}
                    </td>
                    <td style={{ ...td, maxWidth: 360 }}>
                      {editing?.id === p.id && editing.field === 'designation' ? (
                        <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                          <input
                            autoFocus
                            value={editDraft}
                            onChange={(e) => setEditDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveEdit()
                              if (e.key === 'Escape') cancelEdit()
                            }}
                            disabled={busy}
                            style={{
                              flex: 1,
                              padding: '4px 7px',
                              borderRadius: 5,
                              border: '1px solid rgba(59,130,246,0.45)',
                              background: 'var(--bg-elevated)',
                              color: 'var(--text-primary)',
                              fontSize: 12.5,
                              outline: 'none',
                              minWidth: 240,
                            }}
                          />
                          <button onClick={saveEdit} disabled={busy} title="Enregistrer (Entrée)" style={inlineBtn}>
                            <CheckCircle2 size={11} color="#34d399" />
                          </button>
                          <button onClick={cancelEdit} title="Annuler (Échap)" style={inlineBtn}>
                            <X size={11} color="#f87171" />
                          </button>
                        </div>
                      ) : (
                        <div
                          onClick={() => startEdit(p, 'designation')}
                          title={(p.designation || 'Cliquer pour éditer la désignation') as string}
                          style={{
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                            fontWeight: 500,
                            cursor: 'pointer',
                            padding: '2px 6px',
                            borderRadius: 4,
                            color: p.designation ? 'var(--text-primary)' : 'var(--text-muted)',
                            fontStyle: p.designation ? 'normal' : 'italic',
                          }}
                          onMouseEnter={(e) => {
                            e.currentTarget.style.background = 'var(--bg-elevated)'
                          }}
                          onMouseLeave={(e) => {
                            e.currentTarget.style.background = 'transparent'
                          }}
                        >
                          {p.designation || '— Cliquer pour éditer —'}
                        </div>
                      )}
                    </td>
                    <td style={{ ...td, color: 'var(--text-secondary)' }}>
                      {editing?.id === p.id && editing.field === 'source_categorie' ? (
                        <InlineEditInput
                          value={editDraft}
                          onChange={setEditDraft}
                          onSave={saveEdit}
                          onCancel={cancelEdit}
                          busy={busy}
                        />
                      ) : (
                        <span
                          onClick={() => startEdit(p, 'source_categorie')}
                          title="Cliquer pour éditer"
                          style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 4 }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          {fmt(p.source_categorie)}
                          {p.proposed_sous_famille_id && (
                            <span style={{ fontSize: 10.5, color: 'var(--text-muted)', marginLeft: 4 }}>
                              → SF#{p.proposed_sous_famille_id}
                            </span>
                          )}
                        </span>
                      )}
                    </td>
                    <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>
                      {editing?.id === p.id && editing.field === 'tarif' ? (
                        <InlineEditInput
                          value={editDraft}
                          onChange={setEditDraft}
                          onSave={saveEdit}
                          onCancel={cancelEdit}
                          busy={busy}
                          monospace
                        />
                      ) : (
                        <span
                          onClick={() => startEdit(p, 'tarif', 'number')}
                          title="Cliquer pour éditer"
                          style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 4 }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          {fmt(p.tarif)}
                        </span>
                      )}
                    </td>
                    <td style={{ ...td, fontVariantNumeric: 'tabular-nums' }}>
                      {editing?.id === p.id && editing.field === 'reduction' ? (
                        <InlineEditInput
                          value={editDraft}
                          onChange={setEditDraft}
                          onSave={saveEdit}
                          onCancel={cancelEdit}
                          busy={busy}
                          monospace
                        />
                      ) : (
                        <span
                          onClick={() => startEdit(p, 'reduction', 'number')}
                          title="Cliquer pour éditer"
                          style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 4 }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          {p.reduction !== null ? `${p.reduction}%` : '—'}
                        </span>
                      )}
                    </td>
                    <td style={{ ...td, fontVariantNumeric: 'tabular-nums', color: '#67e8f9' }}>
                      {fmt(p.prix_remise)}
                    </td>
                    <td style={{ ...td, fontFamily: 'var(--font-mono)', fontSize: 11 }}>
                      {editing?.id === p.id && editing.field === 'ean' ? (
                        <InlineEditInput
                          value={editDraft}
                          onChange={setEditDraft}
                          onSave={saveEdit}
                          onCancel={cancelEdit}
                          busy={busy}
                          monospace
                        />
                      ) : (
                        <span
                          onClick={() => startEdit(p, 'ean')}
                          title="Cliquer pour éditer"
                          style={{ cursor: 'pointer', padding: '2px 5px', borderRadius: 4 }}
                          onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                          onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                        >
                          {fmt(p.ean)}
                        </span>
                      )}
                    </td>
                    {customFields.map((cf) => {
                      const fieldKey = `extra:${cf.field_key}`
                      const cur = (p.extra_fields as any)?.[cf.field_key]
                      return (
                        <td key={cf.id} style={{ ...td, fontSize: 12 }}>
                          {editing?.id === p.id && editing.field === fieldKey ? (
                            <InlineEditInput
                              value={editDraft}
                              onChange={setEditDraft}
                              onSave={saveEdit}
                              onCancel={cancelEdit}
                              busy={busy}
                              monospace={cf.field_type !== 'text'}
                            />
                          ) : (
                            <span
                              onClick={() => startEdit(p, fieldKey, cf.field_type)}
                              title={`Cliquer pour éditer (${cf.field_type})`}
                              style={{
                                cursor: 'pointer',
                                padding: '2px 5px',
                                borderRadius: 4,
                                color: cur != null && cur !== '' ? 'var(--text-primary)' : 'var(--text-muted)',
                                fontStyle: cur != null && cur !== '' ? 'normal' : 'italic',
                              }}
                              onMouseEnter={(e) => (e.currentTarget.style.background = 'var(--bg-elevated)')}
                              onMouseLeave={(e) => (e.currentTarget.style.background = 'transparent')}
                            >
                              {cur != null && cur !== '' ? String(cur) : '—'}
                            </span>
                          )}
                        </td>
                      )
                    })}
                    <td style={{ ...td, fontSize: 11.5, color: 'var(--text-secondary)' }}>
                      {p.match_product_id && (
                        <div style={{ color: '#67e8f9' }}>↪ #{p.match_product_id}</div>
                      )}
                      {p.errors.length > 0 && (
                        <div style={{ color: '#fca5a5', display: 'flex', alignItems: 'center', gap: 4 }}>
                          <AlertTriangle size={11} /> {p.errors[0]}
                        </div>
                      )}
                      {p.warnings.length > 0 && (
                        <div style={{ color: '#fbbf24' }}>{p.warnings[0]}</div>
                      )}
                    </td>
                    <td style={td}>
                      {p.status === 'ignored' ? (
                        <button
                          onClick={() => editStatus(p, 'new')}
                          title="Réactiver"
                          style={iconBtn}
                        >
                          <Eye size={12} />
                        </button>
                      ) : (
                        <button
                          onClick={() => editStatus(p, 'ignored')}
                          title="Ignorer ce produit"
                          style={iconBtn}
                        >
                          <EyeOff size={12} />
                        </button>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {totalPages > 1 && (
          <div
            style={{
              padding: '10px 14px',
              borderTop: '1px solid var(--border)',
              display: 'flex',
              gap: 8,
              alignItems: 'center',
              fontSize: 12,
              color: 'var(--text-muted)',
            }}
          >
            <span>
              {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, data.total)} sur {data.total}
            </span>
            <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
              <Button variant="ghost" size="xs" onClick={() => onPage(Math.max(1, page - 1))} disabled={page <= 1 || busy}>
                ← Précédent
              </Button>
              <span style={{ padding: '4px 8px' }}>
                {page} / {totalPages}
              </span>
              <Button
                variant="ghost"
                size="xs"
                onClick={() => onPage(Math.min(totalPages, page + 1))}
                disabled={page >= totalPages || busy}
              >
                Suivant →
              </Button>
            </div>
          </div>
        )}
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          variant="primary"
          size="md"
          icon={<ArrowRight size={14} />}
          onClick={submitValidate}
          loading={busy}
          disabled={!canValidate}
          title={
            canValidate
              ? 'Valider les produits et générer le rapport final'
              : `Bloqué: ${summary.incomplete} incomplet(s), ${summary.conflict} conflit(s)`
          }
        >
          Valider les produits et continuer
        </Button>
      </div>

      {/* Add-column modal */}
      {showAddColumn && (
        <div
          onClick={() => setShowAddColumn(false)}
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(0,0,0,0.55)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 80,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: 12,
              padding: 18,
              width: 380,
              boxShadow: '0 20px 60px rgba(0,0,0,0.45)',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div>
              <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--text-primary)' }}>
                Nouvelle colonne
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
                Ajoute un champ personnalisé visible sur tous les produits de cette session.
              </div>
            </div>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                Libellé
              </span>
              <input
                autoFocus
                value={newColLabel}
                onChange={(e) => setNewColLabel(e.target.value)}
                placeholder="Ex: Garantie, Pays d'origine, Poids..."
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitNewColumn()
                  if (e.key === 'Escape') setShowAddColumn(false)
                }}
                style={{
                  padding: '8px 10px',
                  borderRadius: 7,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: 13,
                  outline: 'none',
                }}
              />
            </label>
            <label style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                Type
              </span>
              <select
                value={newColType}
                onChange={(e) => setNewColType(e.target.value as any)}
                style={{
                  padding: '7px 10px',
                  borderRadius: 7,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: 13,
                  outline: 'none',
                }}
              >
                <option value="text">Texte</option>
                <option value="number">Nombre (décimal)</option>
                <option value="integer">Entier</option>
              </select>
            </label>
            {newColLabel.trim() && (
              <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Clé technique : <code style={{ color: '#67e8f9' }}>{slugify(newColLabel)}</code>
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
              <Button variant="ghost" size="sm" onClick={() => setShowAddColumn(false)} disabled={busy}>
                Annuler
              </Button>
              <Button
                variant="primary"
                size="sm"
                onClick={submitNewColumn}
                loading={busy}
                disabled={!newColLabel.trim()}
              >
                Créer la colonne
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function Stat({
  n,
  label,
  tone,
}: {
  n: number
  label: string
  tone: 'default' | 'cyan' | 'blue' | 'amber' | 'green' | 'red'
}) {
  const colors: Record<string, string> = {
    default: 'var(--text-secondary)',
    cyan: '#67e8f9',
    blue: '#93c5fd',
    amber: '#fcd34d',
    green: '#6ee7b7',
    red: '#fca5a5',
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
      <span
        style={{
          fontSize: 16,
          fontWeight: 700,
          color: colors[tone],
          fontVariantNumeric: 'tabular-nums',
          lineHeight: 1,
        }}
      >
        {n}
      </span>
      <span
        style={{
          fontSize: 10.5,
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.05em',
          marginTop: 3,
        }}
      >
        {label}
      </span>
    </div>
  )
}

const th: React.CSSProperties = {
  textAlign: 'left',
  padding: '8px 10px',
  fontSize: 10.5,
  fontWeight: 600,
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  borderBottom: '1px solid var(--border)',
  whiteSpace: 'nowrap',
}

const td: React.CSSProperties = {
  padding: '7px 10px',
  verticalAlign: 'middle',
  whiteSpace: 'nowrap',
}

function InlineEditInput({
  value,
  onChange,
  onSave,
  onCancel,
  busy,
  monospace,
}: {
  value: string
  onChange: (v: string) => void
  onSave: () => void
  onCancel: () => void
  busy: boolean
  monospace?: boolean
}) {
  return (
    <span style={{ display: 'inline-flex', gap: 4, alignItems: 'center' }}>
      <input
        autoFocus
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onSave()
          if (e.key === 'Escape') onCancel()
        }}
        disabled={busy}
        style={{
          padding: '4px 7px',
          borderRadius: 5,
          border: '1px solid rgba(59,130,246,0.45)',
          background: 'var(--bg-elevated)',
          color: 'var(--text-primary)',
          fontSize: 12,
          outline: 'none',
          minWidth: 140,
          fontFamily: monospace ? 'var(--font-mono)' : 'inherit',
        }}
      />
      <button onClick={onSave} disabled={busy} title="Enregistrer (Entrée)" style={inlineBtn}>
        <CheckCircle2 size={11} color="#34d399" />
      </button>
      <button onClick={onCancel} title="Annuler (Échap)" style={inlineBtn}>
        <X size={11} color="#f87171" />
      </button>
    </span>
  )
}

const inlineBtn: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid var(--border)',
  borderRadius: 4,
  padding: 3,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
}

const iconBtn: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid var(--border)',
  color: 'var(--text-muted)',
  borderRadius: 6,
  padding: 4,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
}
