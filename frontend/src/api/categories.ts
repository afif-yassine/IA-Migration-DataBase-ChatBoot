import apiClient from './client'
import type { Univers, Famille, SousFamille } from '../types/category'

export async function getCategoryTree(): Promise<Univers[]> {
  const { data } = await apiClient.get<Univers[]>('/tree')
  return data
}

export async function getUnivers() {
  const { data } = await apiClient.get('/univers')
  return data
}

export async function createUnivers(payload: { nom: string; icone?: string; ordre?: number }) {
  const { data } = await apiClient.post('/univers', payload)
  return data
}

export async function createUniversBulk(payload: { noms: string[]; icone?: string }) {
  const { data } = await apiClient.post('/univers/bulk', payload)
  return data
}

export async function updateUnivers(id: number, payload: { nom?: string; icone?: string; ordre?: number }) {
  const { data } = await apiClient.put(`/univers/${id}`, payload)
  return data
}

export async function deleteUnivers(id: number) {
  const { data } = await apiClient.delete(`/univers/${id}`)
  return data
}

export async function getUniversImpact(id: number): Promise<{ familles: number; sous_familles: number; produits: number; message: string }> {
  const { data } = await apiClient.get(`/univers/${id}/impact`)
  return data
}

export async function getFamilles(univers_id?: number) {
  const { data } = await apiClient.get('/familles', {
    params: univers_id ? { univers_id } : {},
  })
  return data
}

export async function createFamille(payload: { nom: string; univers_id: number }) {
  const { data } = await apiClient.post('/familles', payload)
  return data
}

export async function createFamillesBulk(payload: { noms: string[]; univers_id: number }) {
  const { data } = await apiClient.post('/familles/bulk', payload)
  return data
}

export async function updateFamille(id: number, payload: { nom?: string; univers_id?: number }) {
  const { data } = await apiClient.put(`/familles/${id}`, payload)
  return data
}

export async function deleteFamille(id: number) {
  const { data } = await apiClient.delete(`/familles/${id}`)
  return data
}

export async function getFamilleImpact(id: number): Promise<{ sous_familles: number; produits: number; message: string }> {
  const { data } = await apiClient.get(`/familles/${id}/impact`)
  return data
}

export async function getSousFamilles(famille_id?: number) {
  const { data } = await apiClient.get('/sous-familles', {
    params: famille_id ? { famille_id } : {},
  })
  return data
}

export async function createSousFamille(payload: { nom: string; famille_id: number }) {
  const { data } = await apiClient.post('/sous-familles', payload)
  return data
}

export async function createSousFamillesBulk(payload: { noms: string[]; famille_id: number }) {
  const { data } = await apiClient.post('/sous-familles/bulk', payload)
  return data
}

export async function updateSousFamille(id: number, payload: { nom?: string; famille_id?: number }) {
  const { data } = await apiClient.put(`/sous-familles/${id}`, payload)
  return data
}

export async function deleteSousFamille(id: number) {
  const { data } = await apiClient.delete(`/sous-familles/${id}`)
  return data
}

export async function getSousFamilleImpact(id: number): Promise<{ produits: number; message: string }> {
  const { data } = await apiClient.get(`/sous-familles/${id}/impact`)
  return data
}

export async function exportCategories() {
  const response = await apiClient.get('/categories/export', { responseType: 'blob' })
  const url = window.URL.createObjectURL(new Blob([response.data]))
  const link = document.createElement('a')
  link.href = url
  link.setAttribute('download', `categories_export_${new Date().toISOString().split('T')[0]}.json`)
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export async function analyzeCategoryImport(file: File) {
  const formData = new FormData()
  formData.append('file', file)
  const { data } = await apiClient.post('/categories/import/analyze', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return data
}

export async function applyCategoryImport(payload: { 
  adds: any[]; 
  updates: any[]; 
  deletes: any[]; 
}) {
  const { data } = await apiClient.post('/categories/import/apply', payload)
  return data
}
