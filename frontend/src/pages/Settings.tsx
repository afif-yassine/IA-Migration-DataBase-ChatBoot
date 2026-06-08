import { useState, useRef } from 'react'
import { Download, Database, FileJson, CheckCircle2, Loader2, AlertCircle, Upload, ArrowDownUp } from 'lucide-react'

type ExportStatus = 'idle' | 'loading' | 'done' | 'error'

function ExportCard({
  icon: Icon, title, description, endpoint, status, onExport,
}: {
  icon: typeof Download
  title: string
  description: string
  endpoint: string
  status: ExportStatus
  onExport: (endpoint: string) => void
}) {
  return (
    <div style={{
      background: 'var(--bg-surface)', border: '1px solid var(--border)',
      borderRadius: 16, padding: 24, display: 'flex', alignItems: 'center', gap: 20,
      transition: 'border-color 0.2s, box-shadow 0.2s',
    }}
    onMouseEnter={e => {
      e.currentTarget.style.borderColor = 'var(--accent)'
      e.currentTarget.style.boxShadow = '0 0 0 1px var(--accent), 0 4px 24px rgba(59,130,246,0.08)'
    }}
    onMouseLeave={e => {
      e.currentTarget.style.borderColor = 'var(--border)'
      e.currentTarget.style.boxShadow = 'none'
    }}
    >
      <div style={{
        width: 52, height: 52, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center',
        background: 'linear-gradient(135deg, rgba(59,130,246,0.15), rgba(99,102,241,0.10))',
        flexShrink: 0,
      }}>
        <Icon size={24} style={{ color: 'var(--accent-light)' }} />
      </div>

      <div style={{ flex: 1, minWidth: 0 }}>
        <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>{title}</h3>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>{description}</p>
      </div>

      <button
        onClick={() => onExport(endpoint)}
        disabled={status === 'loading'}
        style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '10px 20px',
          borderRadius: 10, border: 'none', cursor: status === 'loading' ? 'wait' : 'pointer',
          fontWeight: 700, fontSize: 13, flexShrink: 0, transition: 'all 0.2s',
          background: status === 'done' ? 'rgba(16,185,129,0.15)' : status === 'error' ? 'rgba(239,68,68,0.15)' : 'var(--accent)',
          color: status === 'done' ? '#10b981' : status === 'error' ? '#ef4444' : '#fff',
          opacity: status === 'loading' ? 0.7 : 1,
        }}
      >
        {status === 'loading' ? (
          <><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> Exportation…</>
        ) : status === 'done' ? (
          <><CheckCircle2 size={15} /> Téléchargé !</>
        ) : status === 'error' ? (
          <><AlertCircle size={15} /> Erreur</>
        ) : (
          <><Download size={15} /> Exporter JSON</>
        )}
      </button>
    </div>
  )
}

function ImportCard({
  onImportDone,
}: {
  onImportDone: (stats: Record<string, number>) => void
}) {
  const [status, setStatus] = useState<ExportStatus>('idle')
  const [result, setResult] = useState<{ message: string; stats: Record<string, number> } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const fileRef = useRef<HTMLInputElement>(null)

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (!file) return
    setStatus('loading')
    setError(null)
    setResult(null)

    try {
      const formData = new FormData()
      formData.append('file', file)

      const res = await fetch('/api/import/json', {
        method: 'POST',
        body: formData,
      })

      if (!res.ok) {
        const body = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }))
        throw new Error(body.detail || `Erreur HTTP ${res.status}`)
      }

      const data = await res.json()
      setResult(data)
      setStatus('done')
      onImportDone(data.stats)
      setTimeout(() => setStatus('idle'), 6000)
    } catch (err: any) {
      setError(err.message || 'Erreur inconnue')
      setStatus('error')
      setTimeout(() => { setStatus('idle'); setError(null) }, 5000)
    }

    // Reset input so the same file can be re-selected
    if (fileRef.current) fileRef.current.value = ''
  }

  return (
    <div style={{
      background: 'var(--bg-surface)', border: '1px solid var(--border)',
      borderRadius: 16, padding: 24, transition: 'border-color 0.2s, box-shadow 0.2s',
    }}
    onMouseEnter={e => {
      e.currentTarget.style.borderColor = '#f59e0b'
      e.currentTarget.style.boxShadow = '0 0 0 1px #f59e0b, 0 4px 24px rgba(245,158,11,0.08)'
    }}
    onMouseLeave={e => {
      e.currentTarget.style.borderColor = 'var(--border)'
      e.currentTarget.style.boxShadow = 'none'
    }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 20 }}>
        <div style={{
          width: 52, height: 52, borderRadius: 14, display: 'flex', alignItems: 'center', justifyContent: 'center',
          background: 'linear-gradient(135deg, rgba(245,158,11,0.15), rgba(234,88,12,0.10))',
          flexShrink: 0,
        }}>
          <Upload size={24} style={{ color: '#f59e0b' }} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <h3 style={{ fontSize: 15, fontWeight: 700, color: 'var(--text-primary)', marginBottom: 4 }}>
            Restaurer depuis JSON
          </h3>
          <p style={{ fontSize: 12, color: 'var(--text-muted)', lineHeight: 1.5 }}>
            Importe un fichier JSON précédemment exporté. <strong style={{ color: '#ef4444' }}>Attention : cela remplace tous les produits existants</strong>.
          </p>
        </div>

        <label style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '10px 20px',
          borderRadius: 10, border: 'none', cursor: status === 'loading' ? 'wait' : 'pointer',
          fontWeight: 700, fontSize: 13, flexShrink: 0, transition: 'all 0.2s',
          background: status === 'done' ? 'rgba(16,185,129,0.15)' : status === 'error' ? 'rgba(239,68,68,0.15)' : 'rgba(245,158,11,0.15)',
          color: status === 'done' ? '#10b981' : status === 'error' ? '#ef4444' : '#f59e0b',
          opacity: status === 'loading' ? 0.7 : 1,
        }}>
          <input
            ref={fileRef}
            type="file"
            accept=".json"
            style={{ display: 'none' }}
            onChange={handleFile}
            disabled={status === 'loading'}
          />
          {status === 'loading' ? (
            <><Loader2 size={15} style={{ animation: 'spin 1s linear infinite' }} /> Import…</>
          ) : status === 'done' ? (
            <><CheckCircle2 size={15} /> Restauré !</>
          ) : status === 'error' ? (
            <><AlertCircle size={15} /> Erreur</>
          ) : (
            <><Upload size={15} /> Importer JSON</>
          )}
        </label>
      </div>

      {/* Results / Errors */}
      {error && (
        <div style={{
          marginTop: 14, padding: '10px 14px', borderRadius: 10,
          background: 'rgba(239,68,68,0.08)', border: '1px solid rgba(239,68,68,0.2)',
          fontSize: 12, color: '#ef4444', lineHeight: 1.5,
        }}>
          ⚠️ {error}
        </div>
      )}
      {result && status === 'done' && (
        <div style={{
          marginTop: 14, padding: '12px 16px', borderRadius: 10,
          background: 'rgba(16,185,129,0.06)', border: '1px solid rgba(16,185,129,0.2)',
        }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: '#10b981', marginBottom: 8 }}>
            ✅ {result.message}
          </p>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {Object.entries(result.stats).map(([key, val]) => (
              <span key={key} style={{
                display: 'inline-flex', alignItems: 'center', gap: 4,
                padding: '3px 10px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                background: 'rgba(16,185,129,0.1)', color: '#10b981',
              }}>
                {key}: <strong>{val}</strong>
              </span>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

export default function Settings() {
  const [productStatus, setProductStatus] = useState<ExportStatus>('idle')
  const [importStatus, setImportStatus] = useState<ExportStatus>('idle')

  const handleExport = async (endpoint: string) => {
    const setStatus = endpoint.includes('products') ? setProductStatus : setImportStatus
    setStatus('loading')

    try {
      const res = await fetch(`/api/${endpoint}`)
      if (!res.ok) throw new Error(`HTTP ${res.status}`)

      // Get filename from Content-Disposition header or generate one
      const disposition = res.headers.get('Content-Disposition')
      let filename = `export.json`
      if (disposition) {
        const match = disposition.match(/filename=(.+)/i)
        if (match) filename = match[1].replace(/"/g, '')
      }

      const blob = await res.blob()
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)

      setStatus('done')
      setTimeout(() => setStatus('idle'), 3000)
    } catch (err) {
      console.error('Export failed:', err)
      setStatus('error')
      setTimeout(() => setStatus('idle'), 4000)
    }
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24, maxWidth: 800 }}>
      {/* Header */}
      <div>
        <h2 style={{ fontSize: 20, fontWeight: 800, color: 'var(--text-primary)', letterSpacing: '-0.5px' }}>
          Paramètres
        </h2>
        <p style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 2 }}>
          Sauvegarde, restauration & exports de données
        </p>
      </div>

      {/* Section: Round-trip Backup */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <div style={{
            width: 4, height: 20, borderRadius: 2,
            background: 'linear-gradient(180deg, var(--accent), var(--accent-light))',
          }} />
          <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Sauvegarde & Restauration
          </h3>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <ExportCard
            icon={Database}
            title="Exporter les Produits"
            description="Exporte tous les produits avec tous les champs et IDs exactement comme en base de données (référence, tarif, remise, EAN, images en base64…). Réimportable tel quel."
            endpoint="export/products"
            status={productStatus}
            onExport={handleExport}
          />
          <ImportCard
            onImportDone={() => {
              // Force page-level state refresh could be added here
            }}
          />
        </div>
      </div>

      {/* Section: Import Sessions export */}
      <div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 16 }}>
          <div style={{
            width: 4, height: 20, borderRadius: 2,
            background: 'linear-gradient(180deg, #a855f7, #c084fc)',
          }} />
          <h3 style={{ fontSize: 14, fontWeight: 700, color: 'var(--text-primary)', textTransform: 'uppercase', letterSpacing: '0.5px' }}>
            Historique d'Import
          </h3>
        </div>

        <ExportCard
          icon={FileJson}
          title="Exporter les Sessions d'Import"
          description="Exporte l'historique complet des sessions d'import : mappings, produits stagés, propositions de catégories et décisions."
          endpoint="export/imports"
          status={importStatus}
          onExport={handleExport}
        />
      </div>

      {/* Info box */}
      <div style={{
        display: 'flex', alignItems: 'flex-start', gap: 12, padding: '14px 18px',
        background: 'rgba(59,130,246,0.06)', border: '1px solid rgba(59,130,246,0.15)',
        borderRadius: 12, marginTop: 8,
      }}>
        <ArrowDownUp size={18} style={{ color: 'var(--accent-light)', flexShrink: 0, marginTop: 2 }} />
        <div>
          <p style={{ fontSize: 12, color: 'var(--text-secondary)', lineHeight: 1.6 }}>
            Le format <strong style={{ color: 'var(--text-primary)' }}>tvis_produits_v1</strong> est
            un export fidèle de la table produits. Vous pouvez exporter → modifier → ré-importer le même fichier.
            Les images sont encodées en <strong style={{ color: 'var(--text-primary)' }}>base64</strong>.
            Tous les IDs et foreign keys (sous_famille_id, fournisseur_id) sont préservés.
          </p>
        </div>
      </div>

      {/* Keyframe for spinner */}
      <style>{`
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
  )
}
