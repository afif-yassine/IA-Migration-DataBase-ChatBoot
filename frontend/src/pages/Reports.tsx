import { BarChart2 } from 'lucide-react'
import EmptyState from '../components/ui/EmptyState'

export default function Reports() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Rapports</h2>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">Analyses et statistiques du catalogue</p>
      </div>
      <EmptyState
        icon={BarChart2}
        title="Module Rapports — Bientôt disponible"
        description="Des rapports détaillés sur les produits, fournisseurs et imports seront disponibles ici."
      />
    </div>
  )
}
