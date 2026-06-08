import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, Check, Plus, Search, Truck, UserPlus } from 'lucide-react'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import { getSupplierResolution, resolveSupplier } from '../../api/importWizard'
import type {
  ResolveSupplierBody,
  SupplierResolutionResponse,
} from '../../types/importWizard'

interface Props {
  sessionId: string
  onResolved: (r: SupplierResolutionResponse) => void
  onNext: () => void
}

type Mode = 'match' | 'browse' | 'create'

export default function SupplierResolutionStep({ sessionId, onResolved, onNext }: Props) {
  const [data, setData] = useState<SupplierResolutionResponse | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [mode, setMode] = useState<Mode>('match')
  const [search, setSearch] = useState('')
  const [createForm, setCreateForm] = useState({
    nom: '',
    contact: '',
    telephone: '',
    email: '',
    adresse: '',
    notes: '',
  })

  useEffect(() => {
    getSupplierResolution(sessionId)
      .then((r) => {
        setData(r)
        setCreateForm((f) => ({ ...f, nom: r.detected_name || '' }))
        // Pick the most relevant initial mode
        if (r.selected_supplier) setMode('match')
        else if (r.matches.length && r.matches[0].confidence >= 0.85) setMode('match')
        else setMode('create')
      })
      .catch((e) => setError(e.message))
  }, [sessionId])

  const filteredSuppliers = useMemo(() => {
    if (!data) return []
    const q = search.trim().toLowerCase()
    if (!q) return data.all_suppliers.slice(0, 30)
    return data.all_suppliers.filter((s) => s.nom.toLowerCase().includes(q)).slice(0, 30)
  }, [data, search])

  const submit = async (body: ResolveSupplierBody) => {
    try {
      setBusy(true)
      setError(null)
      const r = await resolveSupplier(sessionId, body)
      setData(r)
      onResolved(r)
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
        {error ? error : 'Chargement…'}
      </div>
    )
  }

  const detected = data.detected_name || '—'
  const topMatch = data.matches[0]
  const isResolved = !!data.selected_supplier && data.session.state === 'SUPPLIER_RESOLVED'

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Header card */}
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          padding: 14,
          display: 'flex',
          gap: 16,
          alignItems: 'center',
          flexWrap: 'wrap',
        }}
      >
        <div
          style={{
            width: 44,
            height: 44,
            borderRadius: 11,
            background: 'rgba(34,211,238,0.10)',
            border: '1px solid rgba(34,211,238,0.25)',
            color: '#22d3ee',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <Truck size={20} />
        </div>
        <div style={{ flex: 1, minWidth: 200 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
            Résolution du fournisseur
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Détecté depuis le nom de fichier : <strong style={{ color: 'var(--text-primary)' }}>{detected}</strong>
          </div>
        </div>
        {isResolved && data.selected_supplier && (
          <Badge variant="green">
            <Check size={11} /> Lié à « {data.selected_supplier.nom} »
          </Badge>
        )}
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

      {/* Mode tabs */}
      <div style={{ display: 'flex', gap: 6 }}>
        <ModeTab
          active={mode === 'match'}
          onClick={() => setMode('match')}
          icon={<Truck size={12} />}
          label={`Suggestion${data.matches.length > 1 ? `s (${data.matches.length})` : ''}`}
        />
        <ModeTab
          active={mode === 'browse'}
          onClick={() => setMode('browse')}
          icon={<Search size={12} />}
          label={`Choisir parmi existants (${data.all_suppliers.length})`}
        />
        <ModeTab
          active={mode === 'create'}
          onClick={() => setMode('create')}
          icon={<UserPlus size={12} />}
          label="Créer un nouveau"
        />
      </div>

      {/* Mode content */}
      {mode === 'match' && (
        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: 14,
          }}
        >
          {data.matches.length === 0 ? (
            <p style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              Aucun fournisseur similaire trouvé — créez-en un nouveau.
            </p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
              {data.matches.map((m, i) => {
                const tone =
                  m.confidence >= 0.95 ? 'green' : m.confidence >= 0.8 ? 'cyan' : m.confidence >= 0.6 ? 'amber' : 'default'
                const isSelected = data.selected_supplier?.id === m.id
                return (
                  <div
                    key={m.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      padding: '10px 12px',
                      background: isSelected ? 'rgba(16,185,129,0.08)' : 'var(--bg-elevated)',
                      border: '1px solid',
                      borderColor: isSelected ? 'rgba(16,185,129,0.30)' : 'var(--border)',
                      borderRadius: 8,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 11,
                        color: 'var(--text-muted)',
                        fontVariantNumeric: 'tabular-nums',
                        width: 16,
                      }}
                    >
                      #{i + 1}
                    </span>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 13, fontWeight: 500, color: 'var(--text-primary)' }}>{m.nom}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)', marginTop: 1 }}>
                        ID #{m.id}
                      </div>
                    </div>
                    <Badge variant={tone as any}>{Math.round(m.confidence * 100)}%</Badge>
                    <Button
                      variant={isSelected ? 'secondary' : 'primary'}
                      size="sm"
                      onClick={() => submit({ action: 'use_existing', supplier_id: m.id })}
                      loading={busy}
                      disabled={busy || isSelected}
                    >
                      {isSelected ? 'Sélectionné' : 'Utiliser'}
                    </Button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      )}

      {mode === 'browse' && (
        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: 14,
            display: 'flex',
            flexDirection: 'column',
            gap: 10,
          }}
        >
          <input
            placeholder="Rechercher un fournisseur…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              border: '1px solid var(--border)',
              background: 'var(--bg-elevated)',
              color: 'var(--text-primary)',
              fontSize: 13,
              outline: 'none',
            }}
          />
          <div style={{ maxHeight: 280, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 4 }}>
            {filteredSuppliers.length === 0 ? (
              <p style={{ fontSize: 12.5, color: 'var(--text-muted)', padding: 8 }}>Aucun résultat.</p>
            ) : (
              filteredSuppliers.map((s) => {
                const isSelected = data.selected_supplier?.id === s.id
                return (
                  <button
                    key={s.id}
                    onClick={() => submit({ action: 'use_existing', supplier_id: s.id })}
                    disabled={busy}
                    style={{
                      cursor: busy ? 'not-allowed' : 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      padding: '8px 12px',
                      background: isSelected ? 'rgba(16,185,129,0.08)' : 'var(--bg-elevated)',
                      border: '1px solid',
                      borderColor: isSelected ? 'rgba(16,185,129,0.30)' : 'var(--border)',
                      borderRadius: 7,
                      color: 'var(--text-primary)',
                      fontSize: 12.5,
                      textAlign: 'left',
                    }}
                  >
                    <span>{s.nom}</span>
                    {isSelected ? (
                      <Check size={13} color="#34d399" />
                    ) : (
                      <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>#{s.id}</span>
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}

      {mode === 'create' && (
        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            padding: 14,
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 10,
          }}
        >
          {(
            [
              ['nom', 'Nom *', 'text'],
              ['contact', 'Contact', 'text'],
              ['telephone', 'Téléphone', 'tel'],
              ['email', 'Email', 'email'],
              ['adresse', 'Adresse', 'text'],
              ['notes', 'Notes', 'text'],
            ] as const
          ).map(([key, label, type]) => (
            <label key={key} style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
              <span
                style={{
                  fontSize: 11,
                  fontWeight: 600,
                  color: 'var(--text-muted)',
                  textTransform: 'uppercase',
                  letterSpacing: '0.06em',
                }}
              >
                {label}
              </span>
              <input
                type={type}
                value={createForm[key] as string}
                onChange={(e) => setCreateForm((f) => ({ ...f, [key]: e.target.value }))}
                style={{
                  padding: '7px 10px',
                  borderRadius: 7,
                  border: '1px solid var(--border)',
                  background: 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: 13,
                  outline: 'none',
                }}
              />
            </label>
          ))}
          <div style={{ gridColumn: '1 / -1', display: 'flex', justifyContent: 'flex-end', marginTop: 6 }}>
            <Button
              variant="primary"
              size="md"
              icon={<Plus size={14} />}
              loading={busy}
              disabled={!createForm.nom.trim()}
              onClick={() =>
                submit({
                  action: 'create_new',
                  ...createForm,
                })
              }
            >
              Créer le fournisseur
            </Button>
          </div>
        </div>
      )}

      {/* Footer */}
      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          variant="primary"
          size="md"
          icon={<ArrowRight size={14} />}
          onClick={onNext}
          disabled={!isResolved}
          title={isResolved ? 'Passer à l\'analyse des catégories' : 'Sélectionnez ou créez un fournisseur'}
        >
          Valider et passer aux catégories
        </Button>
      </div>
    </div>
  )
}

function ModeTab({
  active,
  onClick,
  icon,
  label,
}: {
  active: boolean
  onClick: () => void
  icon: React.ReactNode
  label: string
}) {
  return (
    <button
      onClick={onClick}
      style={{
        cursor: 'pointer',
        padding: '7px 12px',
        borderRadius: 8,
        fontSize: 12,
        fontWeight: 500,
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        border: '1px solid',
        borderColor: active ? 'rgba(59,130,246,0.45)' : 'var(--border)',
        background: active ? 'rgba(59,130,246,0.10)' : 'transparent',
        color: active ? '#93c5fd' : 'var(--text-secondary)',
      }}
    >
      {icon}
      {label}
    </button>
  )
}
