export type ImportSessionState =
  | 'DRAFT'
  | 'UPLOADED'
  | 'SCANNED'
  | 'MAPPED'
  | 'SUPPLIER_RESOLVED'
  | 'CATEGORIES_PROPOSED'
  | 'CATEGORIES_VALIDATED'
  | 'PRODUCTS_STAGED'
  | 'CONFLICTS_RESOLVED'
  | 'PRODUCTS_VALIDATED'
  | 'REPORT_GENERATED'
  | 'COMMITTED'
  | 'CANCELLED'
  | 'FAILED'

export interface ImportSessionFile {
  id: number
  original_name: string
  size: number
  uploaded_at: string
}

export interface ImportSession {
  id: string
  state: ImportSessionState
  fournisseur_id: number | null
  fournisseur_detected_name: string | null
  fournisseur_resolution: 'new' | 'existing' | 'fuzzy' | null
  file_id: number | null
  active_sheet: string | null
  created_by: string
  created_at: string
  updated_at: string
  committed_at: string | null
  file?: ImportSessionFile
  stats?: Record<string, number> | null
}

export interface SupplierMatch {
  id: number
  nom: string
  confidence: number
}

export interface ScanColumn {
  index: number
  letter: string
  label: string
  samples: (string | number)[]
  non_null_ratio: number
  inferred_type: 'number' | 'text' | 'date' | 'mixed' | 'empty'
}

export interface ScanSheetSummary {
  name: string
  header_row: number | null
  data_start_row: number | null
  data_end_row: number | null
  n_columns: number
  n_rows: number
  columns: ScanColumn[]
  issues: { row: number; type: string; message: string }[]
  detected_sections: { row: number; label: string }[]
}

export interface ScanSheet {
  id: number
  name: string
  header_row: number | null
  data_start_row: number | null
  data_end_row: number | null
  n_columns: number
  n_rows: number
  summary: ScanSheetSummary | null
}

export interface ScanResponse {
  session: ImportSession
  sheets: ScanSheet[]
  active_sheet: string | null
}

export interface TargetField {
  key: string
  label: string
  description: string
  expected_type: 'number' | 'text' | 'either'
  is_required: boolean
}

export interface ColumnMapping {
  id: number
  excel_column_index: number
  excel_column_label: string
  excel_column_letter: string
  inferred_type: string | null
  non_null_ratio: number
  samples: (string | number)[]
  target_field: string
  confidence: number
  source: string
  validated: boolean
}

export interface MappingResponse {
  session: ImportSession
  sheet: { id: number; name: string; header_row: number | null } | null
  mappings: ColumnMapping[]
  stats: {
    total_columns: number
    mapped: number
    low_confidence: number
    validated: number
  }
}

export interface SupplierLite {
  id: number
  nom: string
}

export interface SupplierFull extends SupplierLite {
  contact?: string
  telephone?: string
  email?: string
  adresse?: string
  notes?: string
}

export interface SupplierResolutionResponse {
  session: ImportSession
  detected_name: string
  matches: { id: number; nom: string; confidence: number }[]
  selected_supplier: SupplierFull | null
  all_suppliers: SupplierLite[]
}

export interface ResolveSupplierBody {
  action: 'use_existing' | 'create_new'
  supplier_id?: number
  nom?: string
  contact?: string
  telephone?: string
  email?: string
  adresse?: string
  notes?: string
}

export interface SimilarSousFamille {
  sous_famille_id: number
  sous_famille_nom: string
  famille_id: number
  famille_nom: string
  univers_id: number
  univers_nom: string
  path: string
  similarity: number
}

export interface CategoryProposal {
  id: number
  source_label: string
  count: number | null
  proposed_action: 'use_existing' | 'ambiguous' | 'create' | 'merge'
  target_univers_id: number | null
  target_famille_id: number | null
  target_sous_famille_id: number | null
  proposed_univers_name: string | null
  proposed_famille_name: string | null
  proposed_sous_famille_name: string | null
  similar_existing: SimilarSousFamille[]
  confidence: number
  ai_reasoning: string
  user_decision: 'use_existing' | 'create' | 'skip' | null
  user_decision_payload: any
  decided_at: string | null
}

export interface TreeFamilleNode {
  famille_id: number
  famille_nom: string
  sous_familles: { id: number; nom: string }[]
}

export interface TreeUniversNode {
  univers_id: number
  univers_nom: string
  familles: TreeFamilleNode[]
}

export interface CategoriesResponse {
  session: ImportSession
  proposals: CategoryProposal[]
  stats: {
    total: number
    use_existing: number
    ambiguous: number
    create: number
    decided: number
  }
  tree: TreeUniversNode[]
}

export interface CategoryDecisionBody {
  decision: 'use_existing' | 'create' | 'skip'
  sous_famille_id?: number
  new_sous_famille_name?: string
  new_famille_id?: number
  new_famille_name?: string
  new_univers_id?: number
}

export type StagingProductStatus =
  | 'new'
  | 'update'
  | 'conflict'
  | 'incomplete'
  | 'ignored'
  | 'validated'

export interface CustomField {
  id: number
  field_key: string
  label: string
  field_type: 'text' | 'number' | 'integer'
  ordre: number
  created_at: string
}

export interface StagingProduct {
  id: number
  source_sheet: string | null
  extra_fields: Record<string, string | number | null>
  reference: string | null
  designation: string | null
  tarif: number | null
  prix_vente: number | null
  reduction: number | null
  prix_remise: number | null
  uq_prix: string | null
  unite_prix: number | null
  min_commande: number | null
  ean: string | null
  conditionnement: string | null
  notes: string | null
  source_categorie: string | null
  proposed_sous_famille_id: number | null
  match_product_id: number | null
  status: StagingProductStatus
  confidence: number
  ai_reasoning: string | null
  errors: string[]
  warnings: string[]
}

export interface ProductsResponse {
  session: ImportSession
  summary: Record<StagingProductStatus | 'total', number>
  products: StagingProduct[]
  page: number
  page_size: number
  total: number
  filter: { status: string | null; q: string | null }
}

export interface AIActionPreview {
  impact_count: number
  sample?: any[]
}

export interface AIAction {
  id: string
  type: string
  description: string
  scope: { target: string; filters?: any; ids?: any[] }
  payload: Record<string, any>
  preview: AIActionPreview
  risk_level: 'low' | 'medium' | 'high'
  confidence: number
  requires_confirmation: boolean
  reversible: boolean
}

export interface AIActionRecord {
  id: number
  session_id: string
  user_message: string | null
  action: AIAction
  status: 'proposed' | 'applied' | 'rejected'
  impact_count: number
  risk_level: 'low' | 'medium' | 'high'
  confidence: number
  preview: AIActionPreview
  created_at: string
  decided_at: string | null
}

export interface AIChatResponse {
  assistant_message: string
  actions: AIActionRecord[]
  live: boolean
}

export interface AIChatMessage {
  id: number
  role: 'user' | 'assistant' | 'system'
  content: string
  created_at: string
  actions: AIActionRecord[]
}

export interface AIMessagesResponse {
  messages: AIChatMessage[]
  live: boolean
  provider: string
}

export interface AutoPilotStep {
  step: string
  status?: string
  [k: string]: any
}

export interface AutoPilotResponse {
  session: ImportSession | null
  steps: AutoPilotStep[]
  errors: { step: string; error: string }[]
  staging_summary: Record<string, number>
}

export interface AIStatusResponse {
  live: boolean
  has_key: boolean
  model: string
  provider: 'gemini' | 'anthropic' | 'stub'
}

export const WIZARD_STEPS: { key: ImportSessionState; label: string }[] = [
  { key: 'UPLOADED',             label: 'Upload' },
  { key: 'SCANNED',              label: 'Scan' },
  { key: 'MAPPED',               label: 'Mapping' },
  { key: 'SUPPLIER_RESOLVED',    label: 'Fournisseur' },
  { key: 'CATEGORIES_PROPOSED',  label: 'Catégories' },
  { key: 'CATEGORIES_VALIDATED', label: 'Validation' },
  { key: 'PRODUCTS_STAGED',      label: 'Produits' },
  { key: 'CONFLICTS_RESOLVED',   label: 'Conflits' },
  { key: 'PRODUCTS_VALIDATED',   label: 'Produits OK' },
  { key: 'REPORT_GENERATED',     label: 'Rapport' },
  { key: 'COMMITTED',            label: 'Import' },
]
