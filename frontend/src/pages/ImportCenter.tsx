import { UploadCloud } from 'lucide-react'
import EmptyState from '../components/ui/EmptyState'

export default function ImportCenter() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Centre d'import</h2>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">Importation et validation de fichiers Excel fournisseurs</p>
      </div>
      <EmptyState
        icon={UploadCloud}
        title="Module en cours de développement"
        description="Le centre d'import sera disponible en Phase 3. En attendant, utilisez l'ancien interface sur http://localhost:8001"
      />
    </div>
  )
}
