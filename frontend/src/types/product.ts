export interface AliasProduct {
  id: number
  reference: string
  designation: string
  tarif: number
  prix_remise: number
  reduction: number
  fournisseur_nom: string | null
  has_image: 0 | 1
}

export interface Product {
  id: number
  reference: string
  designation: string
  sous_famille_id: number | null
  fournisseur_id: number | null
  min_commande: number
  unite_prix: number
  uq_prix: string
  tarif: number
  prix_vente: number
  reduction: number
  prix_remise: number
  alias_group_id: number | null
  alias_count: number
  aliases: AliasProduct[]
  notes: string
  has_image: 0 | 1
  ean?: string | null
  conditionnement?: string | null
  sous_famille_nom: string | null
  famille_nom: string | null
  univers_nom: string | null
  univers_icone: string | null
  fournisseur_nom: string | null
  created_at: string
  updated_at: string
}

export interface ProductsResponse {
  produits: Product[]
  total: number
  page: number
  per_page: number
  total_pages: number
}

export interface ProductFilters {
  search?: string
  univers_id?: number
  famille_id?: number
  sous_famille_id?: number
  fournisseur_id?: number
  prix_min?: number
  prix_max?: number
  page?: number
  per_page?: number
  sort_by?: string
  sort_dir?: 'asc' | 'desc'
}

export interface LinkedProduct {
  id: number
  reference: string
  designation: string
  tarif: number
  prix_vente: number
  prix_remise: number
  reduction: number
  ean: string | null
  conditionnement: string | null
  fournisseur_id: number | null
  fournisseur_nom: string | null
}

export interface LinkCandidate extends LinkedProduct {
  alias_group_id: number | null
}

export interface SimilarProduct {
  id: number
  reference: string
  designation: string
  tarif: number
  prix_vente: number
  prix_remise: number
  reduction: number
  ean: string | null
  sous_famille_id: number | null
  fournisseur_nom: string | null
  confidence: 'fort' | 'moyen' | 'faible'
  match_reason: string
}
