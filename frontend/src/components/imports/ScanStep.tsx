import { useEffect, useState } from 'react'
import { CheckCircle2, AlertTriangle, FileSpreadsheet, ArrowRight, Pencil, Check, X } from 'lucide-react'
import Button from '../ui/Button'
import Badge from '../ui/Badge'
import {
  setActiveSheet,
  overrideHeaderRow,
  overrideColumnLabel,
} from '../../api/importWizard'
import type { ScanResponse, ScanSheet, ScanColumn } from '../../types/importWizard'

interface Props {
  scan: ScanResponse
  sessionId: string
  onUpdated: (scan: ScanResponse) => void
  onNext: () => void
  nextLoading?: boolean
}

const TYPE_TONE: Record<ScanColumn['inferred_type'], 'blue' | 'cyan' | 'green' | 'amber' | 'default'> = {
  number: 'cyan',
  text: 'blue',
  date: 'green',
  mixed: 'amber',
  empty: 'default',
}

function fmtSample(v: string | number): string {
  if (typeof v === 'number') return Number.isInteger(v) ? String(v) : v.toFixed(2)
  const s = String(v)
  return s.length > 28 ? s.slice(0, 28) + '…' : s
}

function ratioBar(ratio: number) {
  const pct = Math.round(ratio * 100)
  const color = pct >= 80 ? '#34d399' : pct >= 40 ? '#fbbf24' : '#f87171'
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 70 }}>
      <div
        style={{
          width: 38,
          height: 4,
          borderRadius: 3,
          background: 'var(--bg-elevated)',
          overflow: 'hidden',
        }}
      >
        <div style={{ width: `${pct}%`, height: '100%', background: color }} />
      </div>
      <span style={{ fontSize: 11, color: 'var(--text-muted)', fontVariantNumeric: 'tabular-nums' }}>
        {pct}%
      </span>
    </div>
  )
}

export default function ScanStep({ scan, sessionId, onUpdated, onNext, nextLoading }: Props) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const activeName = scan.active_sheet
  const activeSheet: ScanSheet | undefined =
    scan.sheets.find((s) => s.name === activeName) ?? scan.sheets[0]
  const columns = activeSheet?.summary?.columns ?? []

  const [headerInput, setHeaderInput] = useState<string>(
    activeSheet?.header_row ? String(activeSheet.header_row) : '',
  )
  useEffect(() => {
    setHeaderInput(activeSheet?.header_row ? String(activeSheet.header_row) : '')
  }, [activeSheet?.id, activeSheet?.header_row])

  const [editingCol, setEditingCol] = useState<number | null>(null)
  const [labelDraft, setLabelDraft] = useState('')

  const switchSheet = async (name: string) => {
    if (name === activeName) return
    try {
      setBusy(true)
      setError(null)
      const r = await setActiveSheet(sessionId, name)
      onUpdated(r)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const applyHeaderRow = async () => {
    if (!activeSheet) return
    const n = parseInt(headerInput, 10)
    if (!Number.isFinite(n) || n < 1) {
      setError('Numéro de ligne invalide')
      return
    }
    if (n === activeSheet.header_row) return
    try {
      setBusy(true)
      setError(null)
      const r = await overrideHeaderRow(sessionId, activeSheet.id, n)
      onUpdated(r)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const startEdit = (c: ScanColumn) => {
    setEditingCol(c.index)
    setLabelDraft(c.label)
  }

  const cancelEdit = () => {
    setEditingCol(null)
    setLabelDraft('')
  }

  const saveLabel = async () => {
    if (!activeSheet || editingCol === null) return
    try {
      setBusy(true)
      setError(null)
      const r = await overrideColumnLabel(sessionId, activeSheet.id, editingCol, labelDraft.trim())
      onUpdated(r)
      cancelEdit()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Sheet picker */}
      <div
        style={{
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 10,
          padding: 14,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            marginBottom: 12,
          }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
              Feuilles détectées ({scan.sheets.length})
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 2 }}>
              Sélectionnez la feuille principale du fichier fournisseur.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          {scan.sheets.map((sh) => {
            const isActive = sh.name === activeName
            const ok = sh.header_row !== null && sh.n_rows > 0
            return (
              <button
                key={sh.id}
                onClick={() => switchSheet(sh.name)}
                disabled={busy}
                style={{
                  cursor: busy ? 'not-allowed' : 'pointer',
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: '1px solid',
                  borderColor: isActive ? 'rgba(59,130,246,0.45)' : 'var(--border)',
                  background: isActive ? 'rgba(59,130,246,0.10)' : 'var(--bg-elevated)',
                  color: 'var(--text-primary)',
                  fontSize: 12,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'flex-start',
                  gap: 3,
                  minWidth: 160,
                  textAlign: 'left',
                }}
              >
                <span
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontWeight: 600,
                  }}
                >
                  <FileSpreadsheet size={12} />
                  {sh.name}
                  {ok ? (
                    <CheckCircle2 size={12} color="#34d399" />
                  ) : (
                    <AlertTriangle size={12} color="#fbbf24" />
                  )}
                </span>
                <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                  {sh.n_rows} lignes · {sh.n_columns} cols
                  {sh.header_row && ` · en-tête L${sh.header_row}`}
                </span>
              </button>
            )
          })}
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

      {/* Active sheet detail */}
      {activeSheet && (
        <div
          style={{
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 10,
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              padding: '12px 14px',
              borderBottom: '1px solid var(--border)',
              display: 'flex',
              alignItems: 'center',
              gap: 12,
              flexWrap: 'wrap',
            }}
          >
            <div style={{ flex: 1 }}>
              <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
                {activeSheet.name}
              </div>
              <div
                style={{
                  fontSize: 11.5,
                  color: 'var(--text-muted)',
                  marginTop: 2,
                  display: 'flex',
                  gap: 12,
                  flexWrap: 'wrap',
                  alignItems: 'center',
                }}
              >
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                  Ligne d'en-tête
                  <input
                    type="number"
                    min={1}
                    value={headerInput}
                    onChange={(e) => setHeaderInput(e.target.value)}
                    onBlur={applyHeaderRow}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                    }}
                    disabled={busy}
                    style={{
                      width: 56,
                      padding: '3px 6px',
                      borderRadius: 5,
                      border: '1px solid var(--border)',
                      background: 'var(--bg-elevated)',
                      color: 'var(--text-primary)',
                      fontSize: 11.5,
                      fontVariantNumeric: 'tabular-nums',
                      outline: 'none',
                    }}
                  />
                </span>
                {activeSheet.data_start_row !== null && (
                  <span>
                    Données L{activeSheet.data_start_row}–L{activeSheet.data_end_row}
                  </span>
                )}
                <span>{columns.length} colonnes</span>
                {activeSheet.summary?.detected_sections?.length ? (
                  <span>{activeSheet.summary.detected_sections.length} section(s) détectée(s)</span>
                ) : null}
              </div>
            </div>
          </div>

          {columns.length === 0 ? (
            <div style={{ padding: 24, fontSize: 12.5, color: 'var(--text-muted)' }}>
              Aucune colonne exploitable détectée sur cette feuille.
            </div>
          ) : (
            <div style={{ overflowX: 'auto' }}>
              <table
                style={{
                  width: '100%',
                  fontSize: 12.5,
                  borderCollapse: 'collapse',
                  color: 'var(--text-primary)',
                }}
              >
                <thead>
                  <tr style={{ background: 'var(--bg-elevated)' }}>
                    <th style={th}>Col.</th>
                    <th style={th}>Libellé</th>
                    <th style={th}>Type</th>
                    <th style={th}>Remplissage</th>
                    <th style={th}>Échantillons</th>
                  </tr>
                </thead>
                <tbody>
                  {columns.map((c) => (
                    <tr key={c.index} style={{ borderTop: '1px solid var(--border)' }}>
                      <td style={{ ...td, color: 'var(--text-muted)', fontFamily: 'var(--font-mono)' }}>
                        {c.letter}
                      </td>
                      <td style={{ ...td, fontWeight: 500 }}>
                        {editingCol === c.index ? (
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                            <input
                              autoFocus
                              value={labelDraft}
                              onChange={(e) => setLabelDraft(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') saveLabel()
                                if (e.key === 'Escape') cancelEdit()
                              }}
                              style={{
                                padding: '3px 6px',
                                borderRadius: 5,
                                border: '1px solid rgba(59,130,246,0.45)',
                                background: 'var(--bg-elevated)',
                                color: 'var(--text-primary)',
                                fontSize: 12.5,
                                outline: 'none',
                                minWidth: 200,
                              }}
                            />
                            <button
                              onClick={saveLabel}
                              disabled={busy}
                              title="Enregistrer (Entrée)"
                              style={iconBtn}
                            >
                              <Check size={12} color="#34d399" />
                            </button>
                            <button onClick={cancelEdit} title="Annuler (Échap)" style={iconBtn}>
                              <X size={12} color="#f87171" />
                            </button>
                          </span>
                        ) : (
                          <span
                            onClick={() => startEdit(c)}
                            style={{
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 6,
                              cursor: 'pointer',
                              padding: '2px 4px',
                              borderRadius: 4,
                            }}
                            onMouseEnter={(e) => {
                              e.currentTarget.style.background = 'var(--bg-elevated)'
                            }}
                            onMouseLeave={(e) => {
                              e.currentTarget.style.background = 'transparent'
                            }}
                          >
                            {c.label || (
                              <span style={{ color: 'var(--text-muted)', fontStyle: 'italic' }}>
                                (sans libellé)
                              </span>
                            )}
                            <Pencil size={11} color="var(--text-muted)" />
                          </span>
                        )}
                      </td>
                      <td style={td}>
                        <Badge variant={TYPE_TONE[c.inferred_type]}>{c.inferred_type}</Badge>
                      </td>
                      <td style={td}>{ratioBar(c.non_null_ratio)}</td>
                      <td
                        style={{
                          ...td,
                          color: 'var(--text-secondary)',
                          fontFamily: 'var(--font-mono)',
                          fontSize: 11.5,
                        }}
                      >
                        {c.samples.length === 0 ? (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        ) : (
                          c.samples.map(fmtSample).join(' · ')
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      <div style={{ display: 'flex', gap: 8 }}>
        <Button
          variant="primary"
          size="md"
          icon={<ArrowRight size={14} />}
          onClick={onNext}
          loading={nextLoading}
          disabled={!activeSheet || activeSheet.header_row === null}
          title={
            !activeSheet || activeSheet.header_row === null
              ? "Définissez d'abord la ligne d'en-tête"
              : 'Lancer le mapping automatique des colonnes'
          }
        >
          Valider et passer au mapping
        </Button>
      </div>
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

const iconBtn: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid var(--border)',
  borderRadius: 5,
  padding: 3,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
}
