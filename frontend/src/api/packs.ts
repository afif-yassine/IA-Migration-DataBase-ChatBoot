import apiClient from './client'
import type { Pack, PackCreate } from '../types/pack'

export async function getPacks(fournisseurId?: number, productIds?: number[]): Promise<Pack[]> {
  const params: any = {}
  if (fournisseurId) params.fournisseur_id = fournisseurId
  if (productIds && productIds.length > 0) params.product_ids = productIds.join(',')
  const { data } = await apiClient.get<Pack[]>('/packs', { params })
  return data
}

export async function getPack(id: number): Promise<Pack> {
  const { data } = await apiClient.get<Pack>(`/packs/${id}`)
  return data
}

export async function createPack(payload: PackCreate): Promise<{ id: number; message: string }> {
  const { data } = await apiClient.post('/packs', payload)
  return data
}

export async function updatePack(id: number, payload: PackCreate): Promise<{ message: string }> {
  const { data } = await apiClient.put(`/packs/${id}`, payload)
  return data
}

export async function deletePack(id: number): Promise<{ message: string }> {
  const { data } = await apiClient.delete(`/packs/${id}`)
  return data
}
