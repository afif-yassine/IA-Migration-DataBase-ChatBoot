export interface SousFamille {
  id: number
  nom: string
  famille_id: number
  nb_produits: number
}

export interface Famille {
  id: number
  nom: string
  univers_id: number
  nb_sous_familles: number
  nb_produits: number
  sous_familles: SousFamille[]
}

export interface Univers {
  id: number
  nom: string
  icone: string
  ordre: number
  nb_produits: number
  familles: Famille[]
}
