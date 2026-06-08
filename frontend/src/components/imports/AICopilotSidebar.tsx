import { useEffect, useRef, useState } from 'react'
import {
  Sparkles,
  Send,
  X,
  Check,
  AlertTriangle,
  Bot,
  User,
  ChevronRight,
  History,
  MessageSquare,
} from 'lucide-react'
import {
  aiChat,
  aiWelcome,
  applyAIAction,
  getAIMessages,
  getAIStatus,
  listAIActions,
  listProductSheets,
  rejectAIAction,
} from '../../api/importWizard'
import type {
  AIActionRecord,
  AIChatMessage,
  AIStatusResponse,
} from '../../types/importWizard'

type ChatTurn =
  | { kind: 'user'; text: string; ts: number }
  | { kind: 'assistant'; text: string; actions: AIActionRecord[]; ts: number }
  | { kind: 'system'; text: string; ts: number }

interface Props {
  sessionId: string
  open: boolean
  onClose: () => void
  onActionApplied?: () => void
}

const SUGGESTIONS: string[] = [
  'Applique 75% de remise à tous les produits',
  'Ignore tous les produits sans tarif',
  'Complète automatiquement les désignations manquantes',
  'Explique pourquoi cette catégorie a été choisie',
  'Résume les changements avant import',
]

export default function AICopilotSidebar({ sessionId, open, onClose, onActionApplied }: Props) {
  const [tab, setTab] = useState<'chat' | 'history'>('chat')
  const [status, setStatus] = useState<AIStatusResponse | null>(null)
  const [history, setHistory] = useState<AIActionRecord[]>([])
  const [turns, setTurns] = useState<ChatTurn[]>([])
  const [input, setInput] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const scrollRef = useRef<HTMLDivElement>(null)

  // Sheet selector — focus the agent on one feuille at a time
  const [sheets, setSheets] = useState<
    { sheet: string | null; count: number; incomplete: number; conflict: number }[]
  >([])
  const [focusedSheet, setFocusedSheet] = useState<string>('')

  useEffect(() => {
    if (!open) return
    getAIStatus()
      .then(setStatus)
      .catch(() => null)
    listAIActions(sessionId)
      .then((r) => setHistory(r.actions))
      .catch(() => null)
    listProductSheets(sessionId)
      .then((r) => setSheets(r.sheets.filter((s) => s.sheet)))
      .catch(() => null)
    // Load persisted messages, then trigger welcome if empty
    ;(async () => {
      try {
        const r = await getAIMessages(sessionId)
        if (r.messages.length > 0) {
          setTurns(
            r.messages.map((m) =>
              m.role === 'user'
                ? { kind: 'user' as const, text: m.content, ts: Date.parse(m.created_at) }
                : {
                    kind: 'assistant' as const,
                    text: m.content,
                    actions: m.actions,
                    ts: Date.parse(m.created_at),
                  },
            ),
          )
        } else {
          setBusy(true)
          const w = await aiWelcome(sessionId)
          setTurns(
            w.messages.map((m) =>
              m.role === 'user'
                ? { kind: 'user' as const, text: m.content, ts: Date.parse(m.created_at) }
                : {
                    kind: 'assistant' as const,
                    text: m.content,
                    actions: m.actions,
                    ts: Date.parse(m.created_at),
                  },
            ),
          )
          setBusy(false)
        }
      } catch (e: any) {
        setError(e.message)
        setBusy(false)
      }
    })()
  }, [open, sessionId])

  useEffect(() => {
    if (scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [turns.length])

  const send = async (text?: string) => {
    const msg = (text ?? input).trim()
    if (!msg) return
    setInput('')
    setError(null)
    setTurns((t) => [...t, { kind: 'user', text: msg, ts: Date.now() }])
    try {
      setBusy(true)
      const r = await aiChat(sessionId, msg, focusedSheet || undefined)
      setTurns((t) => [
        ...t,
        { kind: 'assistant', text: r.assistant_message, actions: r.actions, ts: Date.now() },
      ])
      if (r.actions.length) {
        const updated = await listAIActions(sessionId)
        setHistory(updated.actions)
      }
    } catch (e: any) {
      setError(e.message)
      setTurns((t) => [...t, { kind: 'system', text: `Erreur: ${e.message}`, ts: Date.now() }])
    } finally {
      setBusy(false)
    }
  }

  const onApply = async (actionId: number) => {
    try {
      setBusy(true)
      await applyAIAction(sessionId, actionId)
      const updated = await listAIActions(sessionId)
      setHistory(updated.actions)
      // Also refresh inline action card status
      setTurns((t) =>
        t.map((turn) =>
          turn.kind === 'assistant'
            ? {
                ...turn,
                actions: turn.actions.map((a) =>
                  a.id === actionId ? { ...a, status: 'applied' as const } : a,
                ),
              }
            : turn,
        ),
      )
      onActionApplied?.()
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  const onReject = async (actionId: number) => {
    try {
      setBusy(true)
      await rejectAIAction(sessionId, actionId)
      const updated = await listAIActions(sessionId)
      setHistory(updated.actions)
      setTurns((t) =>
        t.map((turn) =>
          turn.kind === 'assistant'
            ? {
                ...turn,
                actions: turn.actions.map((a) =>
                  a.id === actionId ? { ...a, status: 'rejected' as const } : a,
                ),
              }
            : turn,
        ),
      )
    } catch (e: any) {
      setError(e.message)
    } finally {
      setBusy(false)
    }
  }

  if (!open) return null

  return (
    <aside
      style={{
        position: 'fixed',
        top: 0,
        right: 0,
        height: '100vh',
        width: 420,
        background: 'var(--bg-base, #0F1B2D)',
        borderLeft: '1px solid var(--border)',
        boxShadow: '-12px 0 32px rgba(0,0,0,0.35)',
        display: 'flex',
        flexDirection: 'column',
        zIndex: 60,
      }}
    >
      {/* Header */}
      <div
        style={{
          padding: '14px 16px',
          borderBottom: '1px solid var(--border)',
          display: 'flex',
          alignItems: 'center',
          gap: 10,
          background:
            'linear-gradient(180deg, rgba(139,92,246,0.10) 0%, rgba(139,92,246,0) 100%)',
        }}
      >
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 10,
            background: 'rgba(139,92,246,0.15)',
            border: '1px solid rgba(139,92,246,0.30)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: '#c4b5fd',
          }}
        >
          <Sparkles size={16} />
        </div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ fontSize: 13, fontWeight: 600, color: 'var(--text-primary)' }}>
            Assistant IA
          </div>
          <div style={{ fontSize: 11, color: 'var(--text-muted)', display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {status?.live ? (
              <>
                <span style={{ color: '#34d399' }}>● Connecté</span>
                <span>·</span>
                <span style={{ color: '#c4b5fd', fontWeight: 600 }}>
                  {status.provider === 'gemini' ? 'Gemini' : status.provider === 'anthropic' ? 'Claude' : status.provider}
                </span>
                <span>· {status.model}</span>
              </>
            ) : (
              <>
                <span style={{ color: '#fbbf24' }}>● Mode stub</span>
                <span>· aucune clé API configurée</span>
              </>
            )}
          </div>
        </div>
        <button onClick={onClose} style={iconBtn} title="Fermer">
          <X size={14} />
        </button>
      </div>

      {/* Sheet focus selector */}
      {sheets.length > 0 && (
        <div
          style={{
            padding: '8px 14px',
            borderBottom: '1px solid var(--border)',
            background: focusedSheet
              ? 'rgba(34,211,238,0.06)'
              : 'transparent',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
          }}
        >
          <label
            style={{
              fontSize: 10,
              fontWeight: 600,
              color: 'var(--text-muted)',
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
            }}
          >
            Feuille focalisée
          </label>
          <select
            value={focusedSheet}
            onChange={(e) => setFocusedSheet(e.target.value)}
            style={{
              padding: '6px 10px',
              borderRadius: 7,
              border: '1px solid',
              borderColor: focusedSheet ? 'rgba(34,211,238,0.45)' : 'var(--border)',
              background: 'var(--bg-elevated)',
              color: focusedSheet ? '#67e8f9' : 'var(--text-primary)',
              fontSize: 12.5,
              outline: 'none',
              fontWeight: 500,
            }}
          >
            <option value="">— Vue globale (toutes les feuilles) —</option>
            {sheets.map((s) => (
              <option key={s.sheet || ''} value={s.sheet || ''}>
                {s.sheet} ({s.count} produits
                {s.incomplete + s.conflict > 0
                  ? ` · ${s.incomplete + s.conflict} à traiter`
                  : ''}
                )
              </option>
            ))}
          </select>
          {focusedSheet && (
            <span style={{ fontSize: 10.5, color: '#67e8f9', marginTop: 2 }}>
              L'agent travaille uniquement sur cette feuille
            </span>
          )}
        </div>
      )}

      {/* Tabs */}
      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)' }}>
        <TabBtn
          active={tab === 'chat'}
          onClick={() => setTab('chat')}
          icon={<MessageSquare size={12} />}
          label="Chat"
        />
        <TabBtn
          active={tab === 'history'}
          onClick={() => setTab('history')}
          icon={<History size={12} />}
          label={`Historique (${history.length})`}
        />
      </div>

      {error && (
        <div
          style={{
            margin: 12,
            background: 'rgba(239,68,68,0.10)',
            border: '1px solid rgba(239,68,68,0.25)',
            color: '#fca5a5',
            padding: '6px 10px',
            borderRadius: 6,
            fontSize: 11.5,
          }}
        >
          {error}
        </div>
      )}

      {/* Content */}
      {tab === 'chat' ? (
        <>
          <div
            ref={scrollRef}
            style={{
              flex: 1,
              overflowY: 'auto',
              padding: 12,
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            {turns.length === 0 && (
              <div
                style={{
                  padding: 14,
                  background: 'var(--bg-elevated)',
                  border: '1px dashed var(--border)',
                  borderRadius: 10,
                  fontSize: 12,
                  color: 'var(--text-secondary)',
                  lineHeight: 1.6,
                }}
              >
                <p style={{ margin: 0, marginBottom: 8, color: 'var(--text-primary)' }}>
                  Comment puis-je t'aider sur cet import ?
                </p>
                <p style={{ margin: 0, marginBottom: 10, fontSize: 11.5, color: 'var(--text-muted)' }}>
                  Exemples de demandes :
                </p>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => send(s)}
                      disabled={busy}
                      style={{
                        textAlign: 'left',
                        background: 'var(--bg-surface)',
                        border: '1px solid var(--border)',
                        borderRadius: 6,
                        padding: '6px 9px',
                        color: 'var(--text-primary)',
                        cursor: 'pointer',
                        fontSize: 11.5,
                        display: 'flex',
                        alignItems: 'center',
                        gap: 6,
                      }}
                    >
                      <ChevronRight size={11} color="var(--text-muted)" />
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {turns.map((t, i) => (
              <ChatBubble
                key={i}
                turn={t}
                onApply={onApply}
                onReject={onReject}
                disabled={busy}
              />
            ))}

            {busy && (
              <div style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--text-muted)', fontSize: 11.5 }}>
                <span
                  style={{
                    width: 12,
                    height: 12,
                    border: '2px solid currentColor',
                    borderTopColor: 'transparent',
                    borderRadius: '50%',
                    animation: 'spin 0.7s linear infinite',
                  }}
                />
                Réflexion en cours…
              </div>
            )}
          </div>

          {/* Input */}
          <div
            style={{
              padding: 10,
              borderTop: '1px solid var(--border)',
              background: 'var(--bg-surface)',
            }}
          >
            <div
              style={{
                display: 'flex',
                gap: 6,
                alignItems: 'flex-end',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                borderRadius: 10,
                padding: '6px 6px 6px 10px',
              }}
            >
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault()
                    send()
                  }
                }}
                placeholder="Demande à l'IA en langage naturel…"
                rows={2}
                style={{
                  flex: 1,
                  background: 'transparent',
                  border: 'none',
                  resize: 'none',
                  outline: 'none',
                  color: 'var(--text-primary)',
                  fontSize: 12.5,
                  fontFamily: 'inherit',
                  lineHeight: 1.5,
                }}
              />
              <button
                onClick={() => send()}
                disabled={busy || !input.trim()}
                title="Envoyer (Entrée)"
                style={{
                  background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
                  border: '1px solid rgba(139,92,246,0.5)',
                  color: '#fff',
                  borderRadius: 8,
                  width: 30,
                  height: 30,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: busy || !input.trim() ? 'not-allowed' : 'pointer',
                  opacity: busy || !input.trim() ? 0.5 : 1,
                }}
              >
                <Send size={13} />
              </button>
            </div>
          </div>
        </>
      ) : (
        <div style={{ flex: 1, overflowY: 'auto', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
          {history.length === 0 ? (
            <p style={{ fontSize: 12, color: 'var(--text-muted)', textAlign: 'center', padding: 24 }}>
              Aucune action IA dans l'historique.
            </p>
          ) : (
            history.map((a) => (
              <ActionCard key={a.id} action={a} disabled={busy} onApply={onApply} onReject={onReject} />
            ))
          )}
        </div>
      )}
    </aside>
  )
}

/* ─── Chat bubble ─── */

function ChatBubble({
  turn,
  onApply,
  onReject,
  disabled,
}: {
  turn: ChatTurn
  onApply: (id: number) => void
  onReject: (id: number) => void
  disabled: boolean
}) {
  if (turn.kind === 'system') {
    return (
      <div
        style={{
          fontSize: 11,
          color: '#fca5a5',
          textAlign: 'center',
          padding: '4px 8px',
          background: 'rgba(239,68,68,0.06)',
          borderRadius: 6,
        }}
      >
        {turn.text}
      </div>
    )
  }

  const isUser = turn.kind === 'user'
  return (
    <div style={{ display: 'flex', gap: 8, flexDirection: isUser ? 'row-reverse' : 'row' }}>
      <div
        style={{
          width: 24,
          height: 24,
          borderRadius: 6,
          background: isUser ? 'rgba(59,130,246,0.15)' : 'rgba(139,92,246,0.15)',
          color: isUser ? '#93c5fd' : '#c4b5fd',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          flexShrink: 0,
        }}
      >
        {isUser ? <User size={12} /> : <Bot size={12} />}
      </div>
      <div style={{ maxWidth: '85%', display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div
          style={{
            background: isUser ? 'rgba(59,130,246,0.10)' : 'var(--bg-surface)',
            border: '1px solid',
            borderColor: isUser ? 'rgba(59,130,246,0.25)' : 'var(--border)',
            borderRadius: 10,
            padding: '8px 11px',
            fontSize: 12.5,
            color: 'var(--text-primary)',
            whiteSpace: 'pre-wrap',
            lineHeight: 1.5,
          }}
        >
          {turn.text}
        </div>
        {turn.kind === 'assistant' &&
          turn.actions.map((a) => (
            <ActionCard key={a.id} action={a} disabled={disabled} onApply={onApply} onReject={onReject} />
          ))}
      </div>
    </div>
  )
}

/* ─── Action card ─── */

function ActionCard({
  action,
  disabled,
  onApply,
  onReject,
}: {
  action: AIActionRecord
  disabled: boolean
  onApply: (id: number) => void
  onReject: (id: number) => void
}) {
  const a = action.action
  const riskColor =
    action.risk_level === 'high'
      ? '#fca5a5'
      : action.risk_level === 'medium'
        ? '#fcd34d'
        : '#6ee7b7'
  const isDecided = action.status !== 'proposed'

  return (
    <div
      style={{
        background: 'var(--bg-elevated)',
        border: '1px solid',
        borderColor:
          action.status === 'applied'
            ? 'rgba(16,185,129,0.30)'
            : action.status === 'rejected'
              ? 'rgba(239,68,68,0.20)'
              : 'rgba(139,92,246,0.30)',
        borderRadius: 9,
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        opacity: action.status === 'rejected' ? 0.6 : 1,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
        <Sparkles size={11} color="#c4b5fd" />
        <span style={{ fontSize: 10.5, fontWeight: 600, color: '#c4b5fd', letterSpacing: '0.04em' }}>
          {a.type}
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontSize: 10, color: riskColor }}>● {action.risk_level}</span>
          <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>
            {Math.round(action.confidence * 100)}%
          </span>
        </span>
      </div>
      <div style={{ fontSize: 12.5, color: 'var(--text-primary)' }}>{a.description}</div>
      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
        Impact : <strong style={{ color: 'var(--text-primary)' }}>{action.impact_count}</strong>{' '}
        élément(s)
      </div>
      {action.status === 'applied' && (
        <div style={{ fontSize: 11, color: '#6ee7b7', display: 'flex', alignItems: 'center', gap: 4 }}>
          <Check size={11} /> Appliquée
        </div>
      )}
      {action.status === 'rejected' && (
        <div style={{ fontSize: 11, color: '#fca5a5', display: 'flex', alignItems: 'center', gap: 4 }}>
          <X size={11} /> Refusée
        </div>
      )}
      {!isDecided && (
        <div style={{ display: 'flex', gap: 6, marginTop: 2 }}>
          <button
            onClick={() => onApply(action.id)}
            disabled={disabled}
            style={{
              flex: 1,
              background: 'linear-gradient(135deg, #8b5cf6 0%, #7c3aed 100%)',
              border: '1px solid rgba(139,92,246,0.5)',
              color: '#fff',
              borderRadius: 6,
              padding: '5px 8px',
              fontSize: 11.5,
              cursor: disabled ? 'not-allowed' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 4,
              opacity: disabled ? 0.5 : 1,
            }}
          >
            <Check size={11} /> Appliquer
          </button>
          <button
            onClick={() => onReject(action.id)}
            disabled={disabled}
            style={{
              background: 'transparent',
              border: '1px solid var(--border)',
              color: 'var(--text-muted)',
              borderRadius: 6,
              padding: '5px 8px',
              fontSize: 11.5,
              cursor: disabled ? 'not-allowed' : 'pointer',
            }}
          >
            <X size={11} />
          </button>
        </div>
      )}
      {action.risk_level === 'high' && !isDecided && (
        <div
          style={{
            fontSize: 10.5,
            color: '#fca5a5',
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            marginTop: 2,
          }}
        >
          <AlertTriangle size={10} /> Risque élevé — vérifier l'aperçu avant d'appliquer.
        </div>
      )}
    </div>
  )
}

function TabBtn({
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
        flex: 1,
        padding: '8px 10px',
        background: active ? 'rgba(139,92,246,0.08)' : 'transparent',
        border: 'none',
        borderBottom: active ? '2px solid #8b5cf6' : '2px solid transparent',
        color: active ? '#c4b5fd' : 'var(--text-secondary)',
        cursor: 'pointer',
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        fontSize: 12,
        fontWeight: 500,
      }}
    >
      {icon}
      {label}
    </button>
  )
}

const iconBtn: React.CSSProperties = {
  background: 'transparent',
  border: '1px solid var(--border)',
  color: 'var(--text-muted)',
  borderRadius: 6,
  padding: 5,
  cursor: 'pointer',
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
}
