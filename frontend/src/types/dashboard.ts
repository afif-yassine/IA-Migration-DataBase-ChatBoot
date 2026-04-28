export interface UniversStat {
  nom: string
  icone: string
  total: number
}

export interface PriceStats {
  min_prix: number | null
  max_prix: number | null
  avg_prix: number | null
}

export interface RecentProduct {
  id: number
  reference: string
  designation: string
  tarif: number
  prix_remise: number
  reduction: number
  sous_famille_nom: string | null
}

export interface DashboardData {
  total_produits: number
  total_familles: number
  total_sous_familles: number
  total_fournisseurs: number
  par_univers: UniversStat[]
  prix: PriceStats | null
  recents: RecentProduct[]
}
