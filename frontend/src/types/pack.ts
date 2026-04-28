export interface PackItem {
  id?: number
  pack_id?: number
  produit_id: number
  quantity: number
  reference?: string
  designation?: string
  tarif?: number
  prix_vente?: number
  prix_remise?: number
  fournisseur_id?: number
}

export interface Pack {
  id: number
  fournisseur_id: number
  name: string
  description: string
  reduction: number
  active: number
  start_date: string | null
  end_date: string | null
  created_at: string
  updated_at: string
  fournisseur_nom?: string
  item_count?: number
  items?: PackItem[]
}

export interface PackCreate {
  fournisseur_id: number
  name: string
  description: string
  reduction: number
  active: number
  start_date: string | null
  end_date: string | null
  items: PackItem[]
}
