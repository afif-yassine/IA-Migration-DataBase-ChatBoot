export interface Supplier {
  id: number
  nom: string
  contact: string
  telephone: string
  email: string
  adresse: string
  notes: string
  nb_produits: number
  created_at: string
  updated_at: string
}

export interface SupplierCreate {
  nom: string
  contact?: string
  telephone?: string
  email?: string
  adresse?: string
  notes?: string
}
