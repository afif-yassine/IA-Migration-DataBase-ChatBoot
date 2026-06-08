import apiClient from './client'
import type {
  AIActionRecord,
  AIChatResponse,
  AIMessagesResponse,
  AIStatusResponse,
  AutoPilotResponse,
  CategoriesResponse,
  CategoryDecisionBody,
  ImportSession,
  MappingResponse,
  ProductsResponse,
  ResolveSupplierBody,
  ScanResponse,
  StagingProduct,
  SupplierMatch,
  SupplierResolutionResponse,
  TargetField,
} from '../types/importWizard'

export async function listImportSessions(state?: string): Promise<ImportSession[]> {
  const { data } = await apiClient.get<ImportSession[]>('/imports/sessions', {
    params: state ? { state } : undefined,
  })
  return data
}

export async function createImportSession(): Promise<ImportSession> {
  const { data } = await apiClient.post<ImportSession>('/imports/sessions', {})
  return data
}

export async function getImportSession(id: string): Promise<ImportSession> {
  const { data } = await apiClient.get<ImportSession>(`/imports/sessions/${id}`)
  return data
}

export async function deleteImportSession(id: string): Promise<{ deleted: boolean }> {
  const { data } = await apiClient.delete(`/imports/sessions/${id}`)
  return data
}

export async function uploadImportFile(
  id: string,
  file: File,
): Promise<{ session: ImportSession; supplier_match: SupplierMatch | null }> {
  const fd = new FormData()
  fd.append('file', file)
  const { data } = await apiClient.post(`/imports/sessions/${id}/upload`, fd, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 120000,
  })
  return data
}

export async function runScan(id: string): Promise<ScanResponse> {
  const { data } = await apiClient.post<ScanResponse>(`/imports/sessions/${id}/scan`, null, {
    timeout: 180000,
  })
  return data
}

export async function getScanResult(id: string): Promise<ScanResponse> {
  const { data } = await apiClient.get<ScanResponse>(`/imports/sessions/${id}/scan-result`)
  return data
}

export async function setActiveSheet(id: string, sheetName: string): Promise<ScanResponse> {
  const { data } = await apiClient.put<ScanResponse>(`/imports/sessions/${id}/active-sheet`, {
    sheet_name: sheetName,
  })
  return data
}

export async function overrideHeaderRow(
  sessionId: string,
  sheetId: number,
  headerRow: number,
): Promise<ScanResponse> {
  const { data } = await apiClient.put<ScanResponse>(
    `/imports/sessions/${sessionId}/sheets/${sheetId}/header-row`,
    { header_row: headerRow },
  )
  return data
}

export async function overrideColumnLabel(
  sessionId: string,
  sheetId: number,
  columnIndex: number,
  label: string,
): Promise<ScanResponse> {
  const { data } = await apiClient.put<ScanResponse>(
    `/imports/sessions/${sessionId}/sheets/${sheetId}/columns/${columnIndex}`,
    { label },
  )
  return data
}

export async function getTargetFields(): Promise<TargetField[]> {
  const { data } = await apiClient.get<TargetField[]>('/imports/target-fields')
  return data
}

export async function runAutoMap(id: string): Promise<MappingResponse> {
  const { data } = await apiClient.post<MappingResponse>(`/imports/sessions/${id}/auto-map`)
  return data
}

export async function getColumnMappings(id: string): Promise<MappingResponse> {
  const { data } = await apiClient.get<MappingResponse>(
    `/imports/sessions/${id}/column-mappings`,
  )
  return data
}

export async function updateColumnMapping(
  sessionId: string,
  mappingId: number,
  patch: { target_field?: string; validated?: boolean },
): Promise<MappingResponse> {
  const { data } = await apiClient.put<MappingResponse>(
    `/imports/sessions/${sessionId}/column-mappings/${mappingId}`,
    patch,
  )
  return data
}

export async function validateAllMappings(sessionId: string): Promise<MappingResponse> {
  const { data } = await apiClient.post<MappingResponse>(
    `/imports/sessions/${sessionId}/column-mappings/validate-all`,
  )
  return data
}

export async function getSupplierResolution(id: string): Promise<SupplierResolutionResponse> {
  const { data } = await apiClient.get<SupplierResolutionResponse>(
    `/imports/sessions/${id}/supplier-resolution`,
  )
  return data
}

export async function resolveSupplier(
  id: string,
  body: ResolveSupplierBody,
): Promise<SupplierResolutionResponse> {
  const { data } = await apiClient.post<SupplierResolutionResponse>(
    `/imports/sessions/${id}/resolve-supplier`,
    body,
  )
  return data
}

export async function runAnalyzeCategories(id: string): Promise<CategoriesResponse> {
  const { data } = await apiClient.post<CategoriesResponse>(
    `/imports/sessions/${id}/analyze-categories`,
    null,
    { timeout: 120000 },
  )
  return data
}

export async function getCategoryProposals(id: string): Promise<CategoriesResponse> {
  const { data } = await apiClient.get<CategoriesResponse>(
    `/imports/sessions/${id}/category-proposals`,
  )
  return data
}

export async function decideCategory(
  sessionId: string,
  proposalId: number,
  body: CategoryDecisionBody,
): Promise<CategoriesResponse> {
  const { data } = await apiClient.put<CategoriesResponse>(
    `/imports/sessions/${sessionId}/category-proposals/${proposalId}`,
    body,
  )
  return data
}

export async function validateCategories(sessionId: string): Promise<CategoriesResponse> {
  const { data } = await apiClient.post<CategoriesResponse>(
    `/imports/sessions/${sessionId}/validate-categories`,
  )
  return data
}

export async function runStructureProducts(id: string): Promise<ProductsResponse> {
  const { data } = await apiClient.post<ProductsResponse>(
    `/imports/sessions/${id}/structure-products`,
    null,
    { timeout: 300000 },
  )
  return data
}

export async function getStagingProducts(
  id: string,
  params: { status?: string; q?: string; sheet?: string; page?: number; page_size?: number } = {},
): Promise<ProductsResponse> {
  const { data } = await apiClient.get<ProductsResponse>(
    `/imports/sessions/${id}/products`,
    { params },
  )
  return data
}

export async function listProductSheets(
  id: string,
): Promise<{ sheets: { sheet: string | null; count: number; incomplete: number; conflict: number }[] }> {
  const { data } = await apiClient.get(`/imports/sessions/${id}/products/sheets`)
  return data
}

/* ── Custom session fields ─────────────────────────────────────── */

export async function listCustomFields(
  sessionId: string,
): Promise<{ fields: import('../types/importWizard').CustomField[] }> {
  const { data } = await apiClient.get(`/imports/sessions/${sessionId}/custom-fields`)
  return data
}

export async function createCustomField(
  sessionId: string,
  body: { field_key: string; label: string; field_type: 'text' | 'number' | 'integer' },
): Promise<import('../types/importWizard').CustomField> {
  const { data } = await apiClient.post(
    `/imports/sessions/${sessionId}/custom-fields`,
    body,
  )
  return data
}

export async function deleteCustomField(
  sessionId: string,
  fieldId: number,
): Promise<{ deleted: boolean }> {
  const { data } = await apiClient.delete(
    `/imports/sessions/${sessionId}/custom-fields/${fieldId}`,
  )
  return data
}

export async function patchStagingProduct(
  sessionId: string,
  productId: number,
  patch: Partial<StagingProduct>,
): Promise<StagingProduct> {
  const { data } = await apiClient.put<StagingProduct>(
    `/imports/sessions/${sessionId}/products/${productId}`,
    patch,
  )
  return data
}

export async function bulkProductAction(
  sessionId: string,
  ids: number[],
  action: 'ignore' | 'validate' | 'unignore' | 'mark_new',
): Promise<ProductsResponse> {
  const { data } = await apiClient.post<ProductsResponse>(
    `/imports/sessions/${sessionId}/products/bulk`,
    { ids, action },
  )
  return data
}

export async function validateStagingProducts(sessionId: string): Promise<ProductsResponse> {
  const { data } = await apiClient.post<ProductsResponse>(
    `/imports/sessions/${sessionId}/validate-products`,
  )
  return data
}

/* ── AI Copilot ────────────────────────────────────────────────── */

export async function getAIStatus(): Promise<AIStatusResponse> {
  const { data } = await apiClient.get<AIStatusResponse>('/imports/ai/status')
  return data
}

export async function aiChat(
  sessionId: string,
  message: string,
  sheet?: string,
): Promise<AIChatResponse> {
  const { data } = await apiClient.post<AIChatResponse>(
    `/imports/sessions/${sessionId}/ai/chat`,
    { message, sheet: sheet || null },
    { timeout: 60000 },
  )
  return data
}

export async function aiSuggest(
  sessionId: string,
  target: 'mappings' | 'categories' | 'products',
  options: { status_filter?: string; sheet?: string; limit?: number } = {},
): Promise<{ actions: AIActionRecord[]; live: boolean }> {
  const { data } = await apiClient.post(
    `/imports/sessions/${sessionId}/ai/suggest`,
    { target, ...options },
    { timeout: 90000 },
  )
  return data
}

export async function listAIActions(
  sessionId: string,
  status?: string,
): Promise<{ actions: AIActionRecord[]; live: boolean }> {
  const { data } = await apiClient.get(
    `/imports/sessions/${sessionId}/ai-actions`,
    { params: status ? { status } : undefined },
  )
  return data
}

export async function applyAIAction(
  sessionId: string,
  actionId: number,
): Promise<AIActionRecord> {
  const { data } = await apiClient.post<AIActionRecord>(
    `/imports/sessions/${sessionId}/ai-actions/${actionId}/apply`,
  )
  return data
}

export async function rejectAIAction(
  sessionId: string,
  actionId: number,
): Promise<AIActionRecord> {
  const { data } = await apiClient.post<AIActionRecord>(
    `/imports/sessions/${sessionId}/ai-actions/${actionId}/reject`,
  )
  return data
}

export async function getAIMessages(sessionId: string): Promise<AIMessagesResponse> {
  const { data } = await apiClient.get<AIMessagesResponse>(
    `/imports/sessions/${sessionId}/ai/messages`,
  )
  return data
}

export async function aiWelcome(sessionId: string): Promise<AIMessagesResponse> {
  const { data } = await apiClient.post<AIMessagesResponse>(
    `/imports/sessions/${sessionId}/ai/welcome`,
    null,
    { timeout: 60000 },
  )
  return data
}

export async function runAutoPilot(sessionId: string): Promise<AutoPilotResponse> {
  const { data } = await apiClient.post<AutoPilotResponse>(
    `/imports/sessions/${sessionId}/ai/auto-pilot`,
    null,
    { timeout: 600000 },
  )
  return data
}

export async function runMultiSheetPilot(sessionId: string): Promise<any> {
  const { data } = await apiClient.post(
    `/imports/sessions/${sessionId}/ai/multi-sheet-pilot`,
    null,
    { timeout: 1800000 }, // 30 minutes — multi-sheet can take a while
  )
  return data
}
