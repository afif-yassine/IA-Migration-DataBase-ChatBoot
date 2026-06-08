import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Plus, FileSpreadsheet, Trash2, Clock } from 'lucide-react'
import { Card, PageHeader } from '../components/ui/Card'
import Button from '../components/ui/Button'
import Badge from '../components/ui/Badge'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import EmptyState from '../components/ui/EmptyState'
import {
  listImportSessions,
  createImportSession,
  deleteImportSession,
} from '../api/importWizard'
import type { ImportSession, ImportSessionState } from '../types/importWizard'

type BadgeTone = 'default' | 'blue' | 'cyan' | 'green' | 'amber' | 'red' | 'purple'

const STATE_TONE: Record<ImportSessionState, BadgeTone> = {
  DRAFT: 'default',
  UPLOADED: 'blue',
  SCANNED: 'cyan',
  MAPPED: 'cyan',
  SUPPLIER_RESOLVED: 'cyan',
  CATEGORIES_PROPOSED: 'amber',
  CATEGORIES_VALIDATED: 'amber',
  PRODUCTS_STAGED: 'amber',
  CONFLICTS_RESOLVED: 'amber',
  PRODUCTS_VALIDATED: 'green',
  REPORT_GENERATED: 'green',
  COMMITTED: 'green',
  CANCELLED: 'default',
  FAILED: 'red',
}

function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`
  return `${(n / 1024 / 1024).toFixed(1)} MB`
}

function formatDate(s: string): string {
  try {
    const d = new Date(s.endsWith('Z') ? s : s + 'Z')
    return d.toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })
  } catch {
    return s
  }
}

export default function ImportCenter() {
  const navigate = useNavigate()
  const [sessions, setSessions] = useState<ImportSession[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)

  const load = async () => {
    try {
      setLoading(true)
      setError(null)
      setSessions(await listImportSessions())
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [])

  const handleCreate = async () => {
    try {
      setCreating(true)
      const s = await createImportSession()
      navigate(`/import/${s.id}`)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setCreating(false)
    }
  }

  const handleDelete = async (id: string) => {
    if (!confirm('Supprimer cette session d\'import ?')) return
    try {
      await deleteImportSession(id)
      load()
    } catch (e: any) {
      setError(e.message)
    }
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Centre d'import"
        description="Sessions d'import fournisseur — analyse IA, validation manuelle, commit transactionnel."
        action={
          <Button
            variant="primary"
            size="md"
            icon={<Plus size={14} />}
            onClick={handleCreate}
            loading={creating}
          >
            Nouvel import fournisseur
          </Button>
        }
      />

      {loading ? (
        <LoadingState />
      ) : error ? (
        <ErrorState message={error} onRetry={load} />
      ) : sessions.length === 0 ? (
        <Card>
          <EmptyState
            icon={FileSpreadsheet}
            title="Aucune session d'import"
            description="Créez une session, uploadez un fichier Excel fournisseur, et l'assistant IA prendra le relais."
            action={
              <Button variant="primary" size="md" icon={<Plus size={14} />} onClick={handleCreate} loading={creating}>
                Nouvel import fournisseur
              </Button>
            }
          />
        </Card>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {sessions.map((s) => (
            <Card key={s.id} padded={false} hover>
              <div
                onClick={() => navigate(`/import/${s.id}`)}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 14,
                  padding: '14px 18px',
                  cursor: 'pointer',
                }}
              >
                <div
                  style={{
                    width: 38,
                    height: 38,
                    borderRadius: 9,
                    background: 'var(--bg-elevated)',
                    border: '1px solid var(--border)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: 'var(--text-muted)',
                    flexShrink: 0,
                  }}
                >
                  <FileSpreadsheet size={18} />
                </div>

                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <span
                      style={{
                        fontSize: 13.5,
                        fontWeight: 600,
                        color: 'var(--text-primary)',
                        letterSpacing: '-0.01em',
                      }}
                    >
                      {s.file?.original_name || 'Sans fichier'}
                    </span>
                    {s.fournisseur_detected_name && (
                      <span style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                        · {s.fournisseur_detected_name}
                      </span>
                    )}
                    {s.fournisseur_resolution && (
                      <Badge variant={s.fournisseur_resolution === 'new' ? 'amber' : 'cyan'}>
                        {s.fournisseur_resolution === 'new'
                          ? 'nouveau fournisseur'
                          : s.fournisseur_resolution === 'existing'
                            ? 'fournisseur existant'
                            : 'correspondance approchée'}
                      </Badge>
                    )}
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 12,
                      marginTop: 4,
                      fontSize: 11.5,
                      color: 'var(--text-muted)',
                    }}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                      <Clock size={11} /> {formatDate(s.updated_at)}
                    </span>
                    {s.file && <span>{formatBytes(s.file.size)}</span>}
                    <span style={{ fontFamily: 'var(--font-mono)' }}>{s.id.slice(0, 8)}</span>
                  </div>
                </div>

                <Badge variant={STATE_TONE[s.state]}>{s.state}</Badge>

                <button
                  onClick={(e) => {
                    e.stopPropagation()
                    handleDelete(s.id)
                  }}
                  title="Supprimer la session"
                  style={{
                    background: 'transparent',
                    border: '1px solid var(--border)',
                    color: 'var(--text-muted)',
                    padding: 6,
                    borderRadius: 7,
                    cursor: 'pointer',
                    display: 'flex',
                  }}
                >
                  <Trash2 size={13} />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
