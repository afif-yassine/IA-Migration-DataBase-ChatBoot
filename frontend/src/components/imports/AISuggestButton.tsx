import { useState } from 'react'
import { Sparkles, Check, X } from 'lucide-react'
import { aiSuggest, applyAIAction, rejectAIAction } from '../../api/importWizard'
import type { AIActionRecord } from '../../types/importWizard'

interface Props {
  sessionId: string
  target: 'mappings' | 'categories' | 'products'
  statusFilter?: string
  sheet?: string
  label?: string
  onActionApplied?: () => void
}

export default function AISuggestButton({
  sessionId,
  target,
  statusFilter,
  sheet,
  label = 'Suggérer avec IA',
  onActionApplied,
}: Props) {
  const [busy, setBusy] = useState(false)
  const [actions, setActions] = useState<AIActionRecord[]>([])
  const [error, setError] = useState<string | null>(null)
  const [open, setOpen] = useState(false)

  const trigger = async () => {
    try {
      setBusy(true)
      setError(null)
      const r = await aiSuggest(sessionId, target, {
        status_filter: statusFilter,
        sheet: sheet || undefined,
      })
      setActions(r.actions)
      setOpen(true)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const decide = async (id: number, accept: boolean) => {
    try {
      setBusy(true)
      const updated = accept
        ? await applyAIAction(sessionId, id)
        : await rejectAIAction(sessionId, id)
      setActions((arr) => arr.map((a) => (a.id === id ? updated : a)))
      if (accept) onActionApplied?.()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div style={{ position: 'relative', display: 'inline-block' }}>
      <button
        onClick={trigger}
        disabled={busy}
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          background:
            'linear-gradient(135deg, rgba(139,92,246,0.16) 0%, rgba(139,92,246,0.08) 100%)',
          border: '1px solid rgba(139,92,246,0.40)',
          color: '#c4b5fd',
          padding: '6px 11px',
          borderRadius: 7,
          fontSize: 12,
          fontWeight: 500,
          cursor: busy ? 'not-allowed' : 'pointer',
          opacity: busy ? 0.6 : 1,
        }}
      >
        <Sparkles size={12} />
        {busy ? 'IA en cours…' : label}
      </button>

      {open && actions.length > 0 && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            zIndex: 30,
            width: 360,
            background: 'var(--bg-surface)',
            border: '1px solid rgba(139,92,246,0.30)',
            borderRadius: 10,
            padding: 10,
            boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
            display: 'flex',
            flexDirection: 'column',
            gap: 8,
          }}
        >
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              fontWeight: 600,
              color: '#c4b5fd',
              letterSpacing: '0.05em',
              textTransform: 'uppercase',
            }}
          >
            <Sparkles size={11} /> Suggestions IA ({actions.length})
            <button
              onClick={() => setOpen(false)}
              style={{
                marginLeft: 'auto',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-muted)',
                cursor: 'pointer',
              }}
            >
              <X size={12} />
            </button>
          </div>

          {actions.map((act) => {
            const decided = act.status !== 'proposed'
            return (
              <div
                key={act.id}
                style={{
                  background: 'var(--bg-elevated)',
                  border: '1px solid var(--border)',
                  borderRadius: 7,
                  padding: 8,
                  fontSize: 11.5,
                  color: 'var(--text-primary)',
                  opacity: act.status === 'rejected' ? 0.6 : 1,
                }}
              >
                <div style={{ fontWeight: 500, marginBottom: 3 }}>{act.action.description}</div>
                <div style={{ fontSize: 10.5, color: 'var(--text-muted)' }}>
                  Impact: {act.impact_count} · {Math.round(act.confidence * 100)}% · {act.risk_level}
                </div>
                {act.status === 'applied' && (
                  <div
                    style={{
                      marginTop: 4,
                      fontSize: 10.5,
                      color: '#6ee7b7',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <Check size={10} /> Appliquée
                  </div>
                )}
                {act.status === 'rejected' && (
                  <div
                    style={{
                      marginTop: 4,
                      fontSize: 10.5,
                      color: '#fca5a5',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 3,
                    }}
                  >
                    <X size={10} /> Refusée
                  </div>
                )}
                {!decided && (
                  <div style={{ display: 'flex', gap: 4, marginTop: 6 }}>
                    <button
                      onClick={() => decide(act.id, true)}
                      disabled={busy}
                      style={{
                        flex: 1,
                        background:
                          'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
                        border: '1px solid rgba(139,92,246,0.5)',
                        color: '#fff',
                        borderRadius: 5,
                        padding: '4px 8px',
                        fontSize: 11,
                        cursor: busy ? 'not-allowed' : 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: 4,
                      }}
                    >
                      <Check size={10} /> Appliquer
                    </button>
                    <button
                      onClick={() => decide(act.id, false)}
                      disabled={busy}
                      style={{
                        background: 'transparent',
                        border: '1px solid var(--border)',
                        color: 'var(--text-muted)',
                        borderRadius: 5,
                        padding: '4px 6px',
                        fontSize: 11,
                        cursor: busy ? 'not-allowed' : 'pointer',
                      }}
                    >
                      <X size={10} />
                    </button>
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}

      {open && actions.length === 0 && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            zIndex: 30,
            width: 280,
            background: 'var(--bg-surface)',
            border: '1px solid var(--border)',
            borderRadius: 8,
            padding: '10px 12px',
            fontSize: 11.5,
            color: 'var(--text-muted)',
            boxShadow: '0 10px 30px rgba(0,0,0,0.35)',
          }}
        >
          Aucune suggestion pour cette étape.
          <button
            onClick={() => setOpen(false)}
            style={{
              marginLeft: 8,
              background: 'transparent',
              border: 'none',
              color: 'var(--accent-light)',
              cursor: 'pointer',
              fontSize: 11,
            }}
          >
            Fermer
          </button>
        </div>
      )}

      {error && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 6px)',
            right: 0,
            background: 'rgba(239,68,68,0.10)',
            border: '1px solid rgba(239,68,68,0.30)',
            color: '#fca5a5',
            padding: '6px 10px',
            borderRadius: 6,
            fontSize: 11,
            zIndex: 30,
          }}
        >
          {error}
        </div>
      )}
    </div>
  )
}
