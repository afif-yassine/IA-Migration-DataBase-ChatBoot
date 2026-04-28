import { Settings as SettingsIcon } from 'lucide-react'
import EmptyState from '../components/ui/EmptyState'

export default function Settings() {
  return (
    <div className="space-y-4">
      <div>
        <h2 className="text-lg font-semibold text-[var(--text-primary)]">Paramètres</h2>
        <p className="text-xs text-[var(--text-muted)] mt-0.5">Configuration de l'application</p>
      </div>
      <EmptyState
        icon={SettingsIcon}
        title="Module Paramètres — Bientôt disponible"
        description="Les paramètres de l'application (thème, langue, connexion backend) seront configurables ici."
      />
    </div>
  )
}
