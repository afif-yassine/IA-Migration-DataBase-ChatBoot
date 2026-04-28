import { Gift } from 'lucide-react'
import EmptyState from '../components/ui/EmptyState'

export default function PacksOffers() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Packs & Offres</h2>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">Gestion des offres groupées et remises fournisseurs</p>
      </div>
      <EmptyState
        icon={Gift}
        title="Module Packs & Offres — Bientôt disponible"
        description="Ce module permettra de créer des packs multi-produits avec réductions. Il sera implémenté dans une phase dédiée."
      />
    </div>
  )
}
