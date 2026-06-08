import { useEffect, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, FileSpreadsheet, Sparkles, Wand2 } from 'lucide-react'
import { Card } from '../components/ui/Card'
import Badge from '../components/ui/Badge'
import Button from '../components/ui/Button'
import LoadingState from '../components/ui/LoadingState'
import ErrorState from '../components/ui/ErrorState'
import EmptyState from '../components/ui/EmptyState'
import WizardStepper from '../components/imports/WizardStepper'
import FileUploadCard from '../components/imports/FileUploadCard'
import ScanStep from '../components/imports/ScanStep'
import MappingStep from '../components/imports/MappingStep'
import SupplierResolutionStep from '../components/imports/SupplierResolutionStep'
import CategoriesStep from '../components/imports/CategoriesStep'
import ProductsStep from '../components/imports/ProductsStep'
import AICopilotSidebar from '../components/imports/AICopilotSidebar'
import {
  getColumnMappings,
  getImportSession,
  getScanResult,
  runAutoMap,
  runMultiSheetPilot,
  runScan,
} from '../api/importWizard'
import type {
  ImportSession,
  MappingResponse,
  ScanResponse,
  SupplierMatch,
} from '../types/importWizard'

export default function ImportSessionPage() {
  const { id = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const [session, setSession] = useState<ImportSession | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [supplierMatch, setSupplierMatch] = useState<SupplierMatch | null>(null)
  const [scan, setScan] = useState<ScanResponse | null>(null)
  const [scanning, setScanning] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [mapping, setMapping] = useState<MappingResponse | null>(null)
  const [autoMapping, setAutoMapping] = useState(false)
  const [aiOpen, setAIOpen] = useState(false)
  const [aiBump, setAIBump] = useState(0)
  const [autoPiloting, setAutoPiloting] = useState(false)
  const [viewState, setViewState] = useState<ImportSession['state'] | null>(null)

  const load = async () => {
    try {
      setLoading(true)
      setError(null)
      const s = await getImportSession(id)
      setSession(s)
      const advanced = ['SCANNED', 'MAPPED', 'SUPPLIER_RESOLVED', 'CATEGORIES_PROPOSED',
        'CATEGORIES_VALIDATED', 'PRODUCTS_STAGED', 'CONFLICTS_RESOLVED',
        'PRODUCTS_VALIDATED', 'REPORT_GENERATED', 'COMMITTED']
      if (advanced.includes(s.state)) {
        try {
          setScan(await getScanResult(id))
        } catch { /* ignore — scan may have been wiped */ }
      }
      const mapped = ['MAPPED', 'SUPPLIER_RESOLVED', 'CATEGORIES_PROPOSED',
        'CATEGORIES_VALIDATED', 'PRODUCTS_STAGED', 'CONFLICTS_RESOLVED',
        'PRODUCTS_VALIDATED', 'REPORT_GENERATED', 'COMMITTED']
      if (mapped.includes(s.state)) {
        try {
          setMapping(await getColumnMappings(id))
        } catch { /* ignore */ }
      }
    } catch (e: any) {
      setError(e.message)
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    load()
  }, [id])

  const handleScan = async () => {
    try {
      setScanning(true)
      setScanError(null)
      const r = await runScan(id)
      setScan(r)
      setSession(r.session)
    } catch (e: any) {
      setScanError(e.message)
    } finally {
      setScanning(false)
    }
  }

  const handleMultiSheetPilot = async () => {
    if (!session) return
    if (
      !confirm(
        "L'agent va analyser le fichier (toutes les feuilles si plusieurs), proposer les catégories et structurer les produits. Tu pourras tout corriger ensuite. Continuer ?",
      )
    ) {
      return
    }
    try {
      setAutoPiloting(true)
      setError(null)
      const r = await runMultiSheetPilot(session.id)
      if (r?.session) setSession(r.session)
      setAIBump((n) => n + 1)
      setAIOpen(true)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setAutoPiloting(false)
    }
  }


  const handleAutoMap = async () => {
    try {
      setAutoMapping(true)
      setError(null)
      const r = await runAutoMap(id)
      setMapping(r)
      setSession(r.session)
    } catch (e: any) {
      setError(e.message)
    } finally {
      setAutoMapping(false)
    }
  }

  if (loading) return <LoadingState />
  if (error) return <ErrorState message={error} onRetry={load} />
  if (!session) return null

  // Effective rendered step: user can revisit any previously reached step
  // by clicking the stepper. When viewState is null, we render the current
  // session.state. When the user advances past viewState, we sync back.
  const effectiveState = viewState ?? session.state
  const isViewingPast = viewState !== null && viewState !== session.state

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
      {/* Topbar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          padding: '12px 16px',
          background: 'var(--bg-surface)',
          border: '1px solid var(--border)',
          borderRadius: 10,
        }}
      >
        <button
          onClick={() => navigate('/import')}
          style={{
            background: 'transparent',
            border: '1px solid var(--border)',
            borderRadius: 7,
            padding: 6,
            color: 'var(--text-secondary)',
            cursor: 'pointer',
            display: 'flex',
          }}
          title="Retour au centre d'import"
        >
          <ArrowLeft size={14} />
        </button>

        <div
          style={{
            width: 34,
            height: 34,
            borderRadius: 8,
            background: 'var(--bg-elevated)',
            border: '1px solid var(--border)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            color: 'var(--text-muted)',
          }}
        >
          <FileSpreadsheet size={16} />
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'var(--text-primary)',
              letterSpacing: '-0.01em',
            }}
          >
            {session.file?.original_name || 'Nouvel import — fichier en attente'}
          </div>
          <div
            style={{
              fontSize: 11.5,
              color: 'var(--text-muted)',
              marginTop: 2,
              display: 'flex',
              gap: 10,
              flexWrap: 'wrap',
            }}
          >
            {session.fournisseur_detected_name && (
              <span>Fournisseur détecté : {session.fournisseur_detected_name}</span>
            )}
            <span style={{ fontFamily: 'var(--font-mono)' }}>{session.id.slice(0, 8)}</span>
          </div>
        </div>

        <Badge variant={session.state === 'FAILED' ? 'red' : 'blue'}>{session.state}</Badge>

        {(session.state === 'UPLOADED' ||
          session.state === 'SCANNED' ||
          session.state === 'MAPPED' ||
          session.state === 'SUPPLIER_RESOLVED' ||
          session.state === 'CATEGORIES_PROPOSED' ||
          session.state === 'CATEGORIES_VALIDATED' ||
          session.state === 'PRODUCTS_STAGED') && (
          <button
            onClick={handleMultiSheetPilot}
            disabled={autoPiloting}
            title="L'agent IA exécute toutes les étapes (scan, mapping, catégories, produits) sur l'ensemble du fichier"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background:
                'linear-gradient(135deg, rgba(34,211,238,0.20) 0%, rgba(139,92,246,0.20) 100%)',
              border: '1px solid rgba(34,211,238,0.45)',
              color: '#a5f3fc',
              borderRadius: 8,
              padding: '6px 12px',
              fontSize: 12,
              fontWeight: 600,
              cursor: autoPiloting ? 'not-allowed' : 'pointer',
              opacity: autoPiloting ? 0.6 : 1,
            }}
          >
            <Wand2 size={13} />
            {autoPiloting ? 'Analyse en cours…' : 'Lancer l\'analyse IA'}
          </button>
        )}

        <button
          onClick={() => setAIOpen((v) => !v)}
          title="Assistant IA"
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            background: aiOpen
              ? 'rgba(139,92,246,0.18)'
              : 'linear-gradient(135deg, rgba(139,92,246,0.12) 0%, rgba(139,92,246,0.06) 100%)',
            border: '1px solid rgba(139,92,246,0.35)',
            color: '#c4b5fd',
            borderRadius: 8,
            padding: '6px 11px',
            fontSize: 12,
            fontWeight: 500,
            cursor: 'pointer',
          }}
        >
          <Sparkles size={13} />
          Assistant IA
        </button>
      </div>

      {/* Staging banner */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: '8px 12px',
          background: 'rgba(139,92,246,0.10)',
          border: '1px solid rgba(139,92,246,0.25)',
          borderRadius: 8,
          color: '#c4b5fd',
          fontSize: 12,
        }}
      >
        <Sparkles size={13} />
        Mode staging : aucune écriture en base de production tant que la session n'est pas validée et committée.
      </div>

      <WizardStepper
        state={session.state}
        viewState={viewState ?? session.state}
        onSelect={(s) => setViewState(s === session.state ? null : s)}
      />

      {isViewingPast && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '8px 12px',
            background: 'rgba(34,211,238,0.10)',
            border: '1px solid rgba(34,211,238,0.25)',
            borderRadius: 8,
            color: '#67e8f9',
            fontSize: 12,
          }}
        >
          <ArrowLeft size={13} />
          Vous consultez une étape antérieure ({viewState}). Vos modifications restent prises
          en compte.
          <button
            onClick={() => setViewState(null)}
            style={{
              marginLeft: 'auto',
              background: 'transparent',
              border: '1px solid rgba(34,211,238,0.35)',
              color: '#67e8f9',
              borderRadius: 6,
              padding: '3px 9px',
              fontSize: 11.5,
              cursor: 'pointer',
            }}
          >
            Revenir à l'étape courante ({session.state})
          </button>
        </div>
      )}

      {/* Step content */}
      {effectiveState === 'DRAFT' && (
        <Card>
          <FileUploadCard
            session={session}
            onUploaded={(s, match) => {
              setSession(s)
              setSupplierMatch(match)
            }}
          />
        </Card>
      )}

      {effectiveState === 'UPLOADED' && session.file && (
        <Card>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div>
              <p
                style={{
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--text-primary)',
                  marginBottom: 4,
                }}
              >
                Fichier prêt à être analysé
              </p>
              <p style={{ fontSize: 12, color: 'var(--text-secondary)' }}>
                {session.file.original_name} · {(session.file.size / 1024).toFixed(1)} KB
              </p>
            </div>

            <div
              style={{
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border)',
                borderRadius: 9,
                padding: 12,
                fontSize: 12,
                color: 'var(--text-secondary)',
                lineHeight: 1.6,
              }}
            >
              <div>
                <strong style={{ color: 'var(--text-primary)' }}>Fournisseur détecté :</strong>{' '}
                {session.fournisseur_detected_name || '—'}
              </div>
              <div>
                <strong style={{ color: 'var(--text-primary)' }}>Résolution :</strong>{' '}
                {session.fournisseur_resolution === 'existing'
                  ? 'fournisseur existant trouvé en base'
                  : session.fournisseur_resolution === 'fuzzy'
                    ? `correspondance approchée (${supplierMatch?.nom ?? '?'} – ${
                        supplierMatch ? Math.round(supplierMatch.confidence * 100) : 0
                      }%)`
                    : 'nouveau fournisseur — sera créé après validation'}
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <Button
                variant="primary"
                size="md"
                icon={<Sparkles size={14} />}
                onClick={handleScan}
                loading={scanning}
              >
                Lancer l'analyse
              </Button>
              <Button variant="secondary" size="md" onClick={() => setSession({ ...session, state: 'DRAFT' })}>
                Remplacer le fichier
              </Button>
            </div>

            {scanError && (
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
                {scanError}
              </div>
            )}
          </div>
        </Card>
      )}

      {effectiveState === 'SCANNED' && scan && (
        <ScanStep
          scan={scan}
          sessionId={session.id}
          onUpdated={(r) => {
            setScan(r)
            setSession(r.session)
          }}
          onNext={handleAutoMap}
          nextLoading={autoMapping}
        />
      )}

      {effectiveState === 'MAPPED' && (
        <MappingStep
          sessionId={session.id}
          initial={mapping ?? undefined}
          onUpdated={(r) => {
            setMapping(r)
            setSession(r.session)
          }}
          onNext={() => setSession({ ...session, state: 'SUPPLIER_RESOLVED' })}
        />
      )}

      {effectiveState === 'SUPPLIER_RESOLVED' && (
        <SupplierResolutionStep
          sessionId={session.id}
          onResolved={(r) => setSession(r.session)}
          onNext={() => setSession({ ...session, state: 'CATEGORIES_PROPOSED' })}
        />
      )}

      {effectiveState === 'CATEGORIES_PROPOSED' && (
        <CategoriesStep
          sessionId={session.id}
          onUpdated={(r) => setSession(r.session)}
          onNext={() => setSession({ ...session, state: 'PRODUCTS_STAGED' })}
        />
      )}

      {(effectiveState === 'CATEGORIES_VALIDATED' ||
        effectiveState === 'PRODUCTS_STAGED' ||
        effectiveState === 'CONFLICTS_RESOLVED') && (
        <ProductsStep
          key={`products-${aiBump}`}
          sessionId={session.id}
          onUpdated={(r) => setSession(r.session)}
          onNext={() => { /* next: report */ }}
        />
      )}

      {![
        'DRAFT', 'UPLOADED', 'SCANNED', 'MAPPED', 'SUPPLIER_RESOLVED',
        'CATEGORIES_PROPOSED', 'CATEGORIES_VALIDATED',
        'PRODUCTS_STAGED', 'CONFLICTS_RESOLVED',
      ].includes(effectiveState) && (
        <Card>
          <EmptyState
            icon={Sparkles}
            title={`Étape "${session.state}" — à venir`}
            description="Cette étape du workflow sera livrée dans la prochaine phase de développement."
          />
        </Card>
      )}

      <AICopilotSidebar
        sessionId={session.id}
        open={aiOpen}
        onClose={() => setAIOpen(false)}
        onActionApplied={() => setAIBump((n) => n + 1)}
      />
    </div>
  )
}
