import { useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  RefreshCw,
  CheckCircle2,
  Plus,
  Link2,
  X,
  AlertTriangle,
} from 'lucide-react'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import {
  decideCategory,
  getCategoryProposals,
  runAnalyzeCategories,
  validateCategories,
} from '../../api/importWizard'
import AISuggestButton from './AISuggestButton'
import type {
  CategoriesResponse,
  CategoryProposal,
  TreeUniversNode,
} from '../../types/importWizard'

interface Props {
  sessionId: string
  initial?: CategoriesResponse
  onUpdated: (r: CategoriesResponse) => void
  onNext: () => void
}

const ACTION_TONE: Record<CategoryProposal['proposed_action'], 'green' | 'amber' | 'cyan' | 'purple'> = {
  use_existing: 'green',
  ambiguous: 'amber',
  create: 'cyan',
  merge: 'purple',
}

const ACTION_LABEL: Record<CategoryProposal['proposed_action'], string> = {
  use_existing: 'Existante',
  ambiguous: 'À valider',
  create: 'Nouvelle',
  merge: 'Fusion',
}

export default function CategoriesStep({ sessionId, initial, onUpdated, onNext }: Props) {
  const [data, setData] = useState<CategoriesResponse | null>(initial ?? null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'ambiguous' | 'create' | 'undecided'>('all')

  useEffect(() => {
    if (!initial) {
      getCategoryProposals(sessionId)
        .then((r) => {
          setData(r)
          if (r.proposals.length === 0) {
            // First-time: trigger analysis
            return runAnalyzeCategories(sessionId).then((r2) => {
              setData(r2)
              onUpdated(r2)
            })
          }
        })
        .catch((e) => setError(e.message))
    }
  }, [sessionId])

  const proposals = data?.proposals ?? []
  const filtered = useMemo(() => {
    if (filter === 'all') return proposals
    if (filter === 'undecided') return proposals.filter((p) => !p.user_decision)
    return proposals.filter((p) => p.proposed_action === filter)
  }, [proposals, filter])

  const refresh = async () => {
    try {
      setBusy(true)
      setError(null)
      const r = await runAnalyzeCategories(sessionId)
      setData(r)
      onUpdated(r)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const updateProposal = (next: CategoriesResponse) => {
    setData(next)
    onUpdated(next)
  }

  const submitValidate = async () => {
    try {
      setBusy(true)
      setError(null)
      const r = await validateCategories(sessionId)
      setData(r)
      onUpdated(r)
      onNext()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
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
        {error ? error : 'Analyse des catégories en cours…'}
      </div>
    )
  }

  const { stats } = data
  const allDecided = stats.decided === stats.total && stats.total > 0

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
            Analyse des catégories — {stats.total} source(s) extraite(s)
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Validez chaque catégorie source : utiliser l'existante, créer une nouvelle, ou ignorer.
          </div>
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 18, alignItems: 'center' }}>
          <Stat n={stats.use_existing} label="existantes" tone="green" />
          <Stat n={stats.ambiguous} label="à valider" tone="amber" />
          <Stat n={stats.create} label="nouvelles" tone="cyan" />
          <Stat n={stats.decided} label={`décidées / ${stats.total}`} tone="default" />
        </div>
        <AISuggestButton
          sessionId={sessionId}
          target="categories"
          label="Décider avec IA"
          onActionApplied={() => refresh()}
        />
        <Button variant="secondary" size="sm" icon={<RefreshCw size={12} />} onClick={refresh} loading={busy}>
          Recalculer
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

      {/* Filters */}
      <div style={{ display: 'flex', gap: 6 }}>
        {(
          [
            ['all', `Toutes (${proposals.length})`],
            ['ambiguous', `À valider (${stats.ambiguous})`],
            ['create', `Nouvelles (${stats.create})`],
            ['undecided', `Sans décision (${proposals.length - stats.decided})`],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            onClick={() => setFilter(k)}
            style={{
              padding: '4px 10px',
              borderRadius: 6,
              fontSize: 11.5,
              cursor: 'pointer',
              border: '1px solid',
              borderColor: filter === k ? 'rgba(59,130,246,0.45)' : 'var(--border)',
              background: filter === k ? 'rgba(59,130,246,0.10)' : 'transparent',
              color: filter === k ? '#93c5fd' : 'var(--text-secondary)',
            }}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Proposals */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {filtered.length === 0 ? (
          <div
            style={{
              padding: 24,
              background: 'var(--bg-surface)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              textAlign: 'center',
              fontSize: 12.5,
              color: 'var(--text-muted)',
            }}
          >
            Aucune catégorie correspondant à ce filtre.
          </div>
        ) : (
          filtered.map((p) => (
            <ProposalCard
              key={p.id}
              proposal={p}
              tree={data.tree}
              sessionId={sessionId}
              onChange={updateProposal}
              setBusy={setBusy}
              busy={busy}
              setError={setError}
            />
          ))
        )}
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          variant="primary"
          size="md"
          icon={<ArrowRight size={14} />}
          onClick={submitValidate}
          loading={busy}
          disabled={!allDecided}
          title={
            allDecided
              ? 'Valider et passer aux produits'
              : 'Décidez chaque catégorie avant de valider'
          }
        >
          Valider les catégories et continuer
        </Button>
      </div>
    </div>
  )
}

/* ── Proposal Card ───────────────────────────────────────────────── */

function ProposalCard({
  proposal,
  tree,
  sessionId,
  onChange,
  setBusy,
  busy,
  setError,
}: {
  proposal: CategoryProposal
  tree: TreeUniversNode[]
  sessionId: string
  onChange: (r: CategoriesResponse) => void
  setBusy: (b: boolean) => void
  busy: boolean
  setError: (s: string | null) => void
}) {
  const decided = !!proposal.user_decision
  const tone = ACTION_TONE[proposal.proposed_action]

  const apply = async (body: any) => {
    try {
      setBusy(true)
      setError(null)
      const r = await decideCategory(sessionId, proposal.id, body)
      onChange(r)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div
      style={{
        background: 'var(--bg-surface)',
        border: '1px solid',
        borderColor: decided ? 'rgba(16,185,129,0.30)' : 'var(--border)',
        borderRadius: 10,
        padding: 14,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      {/* Header */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
        <span style={{ fontSize: 13.5, fontWeight: 600, color: 'var(--text-primary)' }}>
          « {proposal.source_label} »
        </span>
        <Badge variant={tone}>{ACTION_LABEL[proposal.proposed_action]}</Badge>
        {proposal.confidence > 0 && (
          <Badge variant="default">{Math.round(proposal.confidence * 100)}%</Badge>
        )}
        {proposal.count !== null && proposal.count !== undefined && proposal.count > 0 && (
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            {proposal.count} produits
          </span>
        )}
        {decided && (
          <Badge variant="green">
            <CheckCircle2 size={11} /> Décidée
          </Badge>
        )}
        <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--text-muted)' }}>
          #{proposal.id}
        </span>
      </div>

      {proposal.ai_reasoning && (
        <p style={{ fontSize: 11.5, color: 'var(--text-muted)', margin: 0 }}>
          {proposal.ai_reasoning}
        </p>
      )}

      {/* Suggestion + similar candidates */}
      {proposal.similar_existing.length > 0 && (
        <div
          style={{
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: 10,
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <div
            style={{
              fontSize: 10.5,
              fontWeight: 600,
              color: 'var(--text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            Sous-familles existantes similaires
          </div>
          {proposal.similar_existing.slice(0, 5).map((s) => {
            const isCurrent = proposal.user_decision_payload?.sous_famille_id === s.sous_famille_id
            return (
              <div
                key={s.sous_famille_id}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '4px 0',
                  fontSize: 12,
                }}
              >
                <span style={{ flex: 1, color: 'var(--text-primary)' }}>
                  <span style={{ color: 'var(--text-muted)' }}>{s.univers_nom} ›</span>{' '}
                  <span style={{ color: 'var(--text-muted)' }}>{s.famille_nom} ›</span>{' '}
                  <strong>{s.sous_famille_nom}</strong>
                </span>
                <Badge
                  variant={s.similarity >= 0.9 ? 'green' : s.similarity >= 0.75 ? 'cyan' : 'amber'}
                >
                  {Math.round(s.similarity * 100)}%
                </Badge>
                <Button
                  variant={isCurrent ? 'secondary' : 'primary'}
                  size="xs"
                  icon={<Link2 size={11} />}
                  disabled={busy || isCurrent}
                  onClick={() =>
                    apply({ decision: 'use_existing', sous_famille_id: s.sous_famille_id })
                  }
                >
                  {isCurrent ? 'Liée' : 'Lier'}
                </Button>
              </div>
            )
          })}
        </div>
      )}

      {/* Create new sub-section */}
      <CreateNewBlock
        proposal={proposal}
        tree={tree}
        busy={busy}
        onApply={apply}
      />

      {/* Skip button */}
      <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
        <Button
          variant="ghost"
          size="xs"
          icon={<X size={11} />}
          onClick={() => apply({ decision: 'skip' })}
          disabled={busy || proposal.user_decision === 'skip'}
        >
          {proposal.user_decision === 'skip' ? 'Ignorée' : 'Ignorer cette catégorie'}
        </Button>
      </div>
    </div>
  )
}

/* ── Create-new block ────────────────────────────────────────────── */

function CreateNewBlock({
  proposal,
  tree,
  busy,
  onApply,
}: {
  proposal: CategoryProposal
  tree: TreeUniversNode[]
  busy: boolean
  onApply: (body: any) => Promise<void>
}) {
  const [open, setOpen] = useState(proposal.proposed_action === 'create' && !proposal.user_decision)
  const [name, setName] = useState(proposal.proposed_sous_famille_name ?? proposal.source_label)
  const [universId, setUniversId] = useState<number | ''>('')
  const [familleMode, setFamilleMode] = useState<'existing' | 'new'>('existing')
  const [familleId, setFamilleId] = useState<number | ''>('')
  const [newFamilleName, setNewFamilleName] = useState('')

  const familles = useMemo(() => {
    return tree.find((u) => u.univers_id === universId)?.familles ?? []
  }, [tree, universId])

  const submit = async () => {
    if (!name.trim()) return
    if (familleMode === 'existing') {
      if (!familleId) return
      await onApply({
        decision: 'create',
        new_sous_famille_name: name.trim(),
        new_famille_id: familleId,
      })
    } else {
      if (!universId || !newFamilleName.trim()) return
      await onApply({
        decision: 'create',
        new_sous_famille_name: name.trim(),
        new_univers_id: universId,
        new_famille_name: newFamilleName.trim(),
      })
    }
  }

  if (!open) {
    return (
      <Button
        variant="ghost"
        size="xs"
        icon={<Plus size={11} />}
        onClick={() => setOpen(true)}
      >
        Créer une nouvelle sous-famille pour cette catégorie
      </Button>
    )
  }

  const inputStyle: React.CSSProperties = {
    padding: '6px 9px',
    borderRadius: 6,
    border: '1px solid var(--border)',
    background: 'var(--bg-elevated)',
    color: 'var(--text-primary)',
    fontSize: 12.5,
    outline: 'none',
  }

  return (
    <div
      style={{
        background: 'rgba(34,211,238,0.06)',
        border: '1px dashed rgba(34,211,238,0.30)',
        borderRadius: 8,
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 600,
          color: 'var(--text-muted)',
          textTransform: 'uppercase',
          letterSpacing: '0.06em',
        }}
      >
        Créer comme nouvelle sous-famille
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
        <input
          placeholder="Nom de la sous-famille"
          value={name}
          onChange={(e) => setName(e.target.value)}
          style={inputStyle}
        />
        <select
          value={universId}
          onChange={(e) => {
            const v = e.target.value ? parseInt(e.target.value, 10) : ''
            setUniversId(v as any)
            setFamilleId('')
          }}
          style={inputStyle}
        >
          <option value="">— Choisir l'univers —</option>
          {tree.map((u) => (
            <option key={u.univers_id} value={u.univers_id}>
              {u.univers_nom}
            </option>
          ))}
        </select>
        {familleMode === 'existing' ? (
          <select
            value={familleId}
            onChange={(e) =>
              setFamilleId(e.target.value ? parseInt(e.target.value, 10) : '')
            }
            disabled={!universId}
            style={inputStyle}
          >
            <option value="">— Famille existante —</option>
            {familles.map((f) => (
              <option key={f.famille_id} value={f.famille_id}>
                {f.famille_nom}
              </option>
            ))}
          </select>
        ) : (
          <input
            placeholder="Nouvelle famille"
            value={newFamilleName}
            onChange={(e) => setNewFamilleName(e.target.value)}
            style={inputStyle}
          />
        )}
      </div>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 11 }}>
        <button
          onClick={() => setFamilleMode(familleMode === 'existing' ? 'new' : 'existing')}
          style={{
            background: 'transparent',
            border: 'none',
            color: 'var(--accent-light)',
            cursor: 'pointer',
            fontSize: 11,
            textDecoration: 'underline',
          }}
        >
          {familleMode === 'existing'
            ? '↳ Ou créer aussi une nouvelle famille'
            : '↳ Utiliser une famille existante'}
        </button>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <Button variant="ghost" size="xs" onClick={() => setOpen(false)} disabled={busy}>
            Annuler
          </Button>
          <Button
            variant="primary"
            size="xs"
            icon={<Plus size={11} />}
            onClick={submit}
            disabled={
              busy ||
              !name.trim() ||
              (familleMode === 'existing' ? !familleId : !universId || !newFamilleName.trim())
            }
          >
            Créer & lier
          </Button>
        </div>
      </div>
      {familleMode === 'new' && !universId && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, color: '#fbbf24' }}>
          <AlertTriangle size={11} /> Sélectionnez d'abord un univers.
        </div>
      )}
    </div>
  )
}

/* ── Stat ────────────────────────────────────────────────────────── */

function Stat({
  n,
  label,
  tone,
}: {
  n: number
  label: string
  tone: 'default' | 'cyan' | 'amber' | 'green'
}) {
  const colors: Record<string, string> = {
    default: 'var(--text-secondary)',
    cyan: '#67e8f9',
    amber: '#fcd34d',
    green: '#6ee7b7',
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
