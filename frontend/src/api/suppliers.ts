import apiClient from './client'
import type { Supplier, SupplierCreate } from '../types/supplier'

export async function getSuppliers(): Promise<Supplier[]> {
  const { data } = await apiClient.get<Supplier[]>('/fournisseurs')
  return data
}

export async function createSupplier(payload: SupplierCreate): Promise<{ id: number; message: string }> {
  const { data } = await apiClient.post('/fournisseurs', payload)
  return data
}

export async function updateSupplier(id: number, payload: SupplierCreate): Promise<{ message: string }> {
  const { data } = await apiClient.put(`/fournisseurs/${id}`, payload)
  return data
}

export async function deleteSupplier(
  id: number,
  options?: { newFournisseurId?: number; deleteProducts?: boolean }
): Promise<{ message: string }> {
  const params: Record<string, string | number> = {}
  if (options?.newFournisseurId !== undefined) params.new_fournisseur_id = options.newFournisseurId
  if (options?.deleteProducts) params.delete_products = 'true'
  const { data } = await apiClient.delete(`/fournisseurs/${id}`, { params })
  return data
}
