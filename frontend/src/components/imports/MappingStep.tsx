import { useEffect, useMemo, useState } from 'react'
import { ArrowRight, RefreshCw, CheckCircle2, AlertTriangle, Filter } from 'lucide-react'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import {
  getColumnMappings,
  getTargetFields,
  runAutoMap,
  updateColumnMapping,
  validateAllMappings,
} from '../../api/importWizard'
import AISuggestButton from './AISuggestButton'
import type {
  ColumnMapping,
  MappingResponse,
  TargetField,
} from '../../types/importWizard'

interface Props {
  sessionId: string
  initial?: MappingResponse
  onUpdated: (m: MappingResponse) => void
  onNext: () => void
}

const SOURCE_TONE: Record<string, 'cyan' | 'blue' | 'purple' | 'default'> = {
  rule: 'cyan',
  fuzzy: 'blue',
  user: 'purple',
  fallback: 'default',
}

function fmtSample(v: string | number): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2)
  const s = String(v)
  return s.length > 22 ? s.slice(0, 22) + '…' : s
}

export default function MappingStep({ sessionId, initial, onUpdated, onNext }: Props) {
  const [data, setData] = useState<MappingResponse | null>(initial ?? null)
  const [targets, setTargets] = useState<TargetField[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [filter, setFilter] = useState<'all' | 'low' | 'mapped' | 'ignored' | 'unvalidated'>('all')

  useEffect(() => {
    getTargetFields().then(setTargets).catch((e) => setError(e.message))
  }, [])

  useEffect(() => {
    if (!initial) {
      getColumnMappings(sessionId)
        .then((r) => setData(r))
        .catch((e) => setError(e.message))
    }
  }, [sessionId, initial])

  const filteredMappings = useMemo(() => {
    if (!data) return []
    return data.mappings.filter((m) => {
      if (filter === 'low') return m.target_field !== 'ignorer' && m.confidence < 0.85
      if (filter === 'mapped') return m.target_field !== 'ignorer'
      if (filter === 'ignored') return m.target_field === 'ignorer'
      if (filter === 'unvalidated') return !m.validated
      return true
    })
  }, [data, filter])

  const refresh = async () => {
    try {
      setBusy(true)
      setError(null)
      const r = await runAutoMap(sessionId)
      setData(r)
      onUpdated(r)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const setTarget = async (m: ColumnMapping, target: string) => {
    try {
      setBusy(true)
      setError(null)
      const r = await updateColumnMapping(sessionId, m.id, { target_field: target })
      setData(r)
      onUpdated(r)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const toggleValidated = async (m: ColumnMapping) => {
    try {
      setBusy(true)
      setError(null)
      const r = await updateColumnMapping(sessionId, m.id, { validated: !m.validated })
      setData(r)
      onUpdated(r)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const validateAll = async () => {
    try {
      setBusy(true)
      setError(null)
      const r = await validateAllMappings(sessionId)
      setData(r)
      onUpdated(r)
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
        {error ? error : 'Chargement du mapping…'}
      </div>
    )
  }

  const { stats } = data
  const requiredOk =
    data.mappings.some((m) => m.target_field === 'reference') &&
    data.mappings.some((m) => m.target_field === 'designation')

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
            Mapping des colonnes — {data.sheet?.name ?? '—'}
          </div>
          <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
            Alignez chaque colonne Excel avec un champ cible du catalogue. Vérifiez les correspondances de faible
            confiance avant de valider.
          </div>
        </div>

        <div style={{ marginLeft: 'auto', display: 'flex', gap: 18, alignItems: 'center' }}>
          <Stat n={stats.total_columns} label="colonnes" tone="default" />
          <Stat n={stats.mapped} label="mappées" tone="cyan" />
          <Stat n={stats.low_confidence} label="faible conf." tone="amber" />
          <Stat n={stats.validated} label="validées" tone="green" />
        </div>

        <div style={{ display: 'flex', gap: 8 }}>
          <AISuggestButton
            sessionId={sessionId}
            target="mappings"
            label="Améliorer avec IA"
            onActionApplied={() => refresh()}
          />
          <Button variant="secondary" size="sm" icon={<RefreshCw size={12} />} onClick={refresh} loading={busy}>
            Recalculer
          </Button>
          <Button variant="ghost" size="sm" onClick={validateAll} disabled={busy}>
            Tout valider
          </Button>
        </div>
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

      {!requiredOk && (
        <div
          style={{
            background: 'rgba(245,158,11,0.10)',
            border: '1px solid rgba(245,158,11,0.25)',
            color: '#fbbf24',
            padding: '8px 12px',
            borderRadius: 8,
            fontSize: 12,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <AlertTriangle size={14} /> Les champs <strong>Référence</strong> et <strong>Désignation</strong> sont
          obligatoires — assignez-les à une colonne avant de continuer.
        </div>
      )}

      {/* Filter bar */}
      <div style={{ display: 'flex', gap: 6, alignItems: 'center', fontSize: 12 }}>
        <Filter size={12} color="var(--text-muted)" />
        {(
          [
            ['all', `Toutes (${data.mappings.length})`],
            ['mapped', `Mappées (${stats.mapped})`],
            ['low', `Faible confiance (${stats.low_confidence})`],
            ['ignored', `Ignorées (${data.mappings.length - stats.mapped})`],
            ['unvalidated', `Non validées (${data.mappings.length - stats.validated})`],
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
                <th style={th}>Col.</th>
                <th style={th}>Libellé Excel</th>
                <th style={th}>Échantillons</th>
                <th style={th}>Champ cible</th>
                <th style={th}>Confiance</th>
                <th style={th}>Statut</th>
              </tr>
            </thead>
            <tbody>
              {filteredMappings.map((m) => (
                <tr key={m.id} style={{ borderTop: '1px solid var(--border)' }}>
                  <td style={{ ...td, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                    {m.excel_column_letter}
                  </td>
                  <td style={{ ...td, fontWeight: 500 }}>
                    {m.excel_column_label || (
                      <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>(sans libellé)</span>
                    )}
                  </td>
                  <td style={{ ...td, color: 'var(--text-secondary)', fontFamily: 'var(--font-mono)', fontSize: 11.5 }}>
                    {m.samples.length === 0 ? (
                      <span style={{ color: 'var(--text-muted)' }}>—</span>
                    ) : (
                      m.samples.slice(0, 3).map(fmtSample).join(' · ')
                    )}
                  </td>
                  <td style={td}>
                    <select
                      value={m.target_field}
                      onChange={(e) => setTarget(m, e.target.value)}
                      disabled={busy}
                      style={{
                        padding: '4px 6px',
                        borderRadius: 6,
                        border: '1px solid var(--border)',
                        background: 'var(--bg-elevated)',
                        color: 'var(--text-primary)',
                        fontSize: 12,
                        minWidth: 170,
                      }}
                    >
                      {targets.map((t) => (
                        <option key={t.key} value={t.key}>
                          {t.label}
                          {t.is_required ? ' *' : ''}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td style={td}>
                    {m.target_field === 'ignorer' ? (
                      <span style={{ color: 'var(--text-muted)', fontSize: 11.5 }}>—</span>
                    ) : (
                      <ConfidenceBar value={m.confidence} source={m.source} />
                    )}
                  </td>
                  <td style={td}>
                    <button
                      onClick={() => toggleValidated(m)}
                      disabled={busy}
                      title={m.validated ? 'Validée — cliquer pour annuler' : 'Marquer comme validée'}
                      style={{
                        background: m.validated ? 'rgba(16,185,129,0.12)' : 'transparent',
                        border: '1px solid',
                        borderColor: m.validated ? 'rgba(16,185,129,0.30)' : 'var(--border)',
                        color: m.validated ? '#6ee7b7' : 'var(--text-muted)',
                        padding: '3px 8px',
                        borderRadius: 6,
                        fontSize: 11,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                      }}
                    >
                      <CheckCircle2 size={11} />
                      {m.validated ? 'Validée' : 'Valider'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          variant="primary"
          size="md"
          icon={<ArrowRight size={14} />}
          disabled={!requiredOk || busy}
          onClick={onNext}
          title={!requiredOk ? 'Référence et Désignation requises' : 'Passer à la résolution fournisseur'}
        >
          Valider et passer à l'étape suivante
        </Button>
      </div>
    </div>
  )
}

function ConfidenceBar({ value, source }: { value: number; source: string }) {
  const pct = Math.round(value * 100)
  const color = pct >= 90 ? '#34d399' : pct >= 70 ? '#22d3ee' : pct >= 50 ? '#fbbf24' : '#f87171'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <div
        style={{
          width: 56,
          height: 4,
          borderRadius: 3,
          background: 'var(--bg-elevated)',
          overflow: 'hidden',
        }}
      >
        <div style={{ width: `${pct}%`, height: '100%', background: color }} />
      </div>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums', minWidth: 30 }}>
        {pct}%
      </span>
      <Badge variant={SOURCE_TONE[source] ?? 'default'}>{source}</Badge>
    </div>
  )
}

function Stat({ n, label, tone }: { n: number; label: string; tone: 'default' | 'cyan' | 'amber' | 'green' }) {
  const colors: Record<string, string> = {
    default: 'var(--text-secondary)',
    cyan: '#67e8f9',
    amber: '#fcd34d',
    green: '#6ee7b7',
  }
  return (
    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start' }}>
      <span style={{ fontSize: 16, fontWeight: 700, color: colors[tone], fontVariantNumeric: 'tabular-nums', lineHeight: 1 }}>
        {n}
      </span>
      <span style={{ fontSize: 10.5, color: 'var(--text-muted)', textTransform: 'uppercase', letterSpacing: '0.05em', marginTop: 3 }}>
        {label}
      </span>
    </div>
  )
}

const th: React.CSSProperties = {
  textAlign: 'left',
  padding: '8px 12px',
  fontSize: 11,
  fontWeight: 600,
  color: 'var(--text-muted)',
  textTransform: 'uppercase',
  letterSpacing: '0.05em',
  borderBottom: '1px solid var(--border)',
}

const td: React.CSSProperties = {
  padding: '8px 12px',
  verticalAlign: 'middle',
}
