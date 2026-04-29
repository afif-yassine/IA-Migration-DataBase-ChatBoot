import apiClient from './client'
import type { Product, ProductsResponse, ProductFilters, SimilarProduct, LinkedProduct, LinkCandidate } from '../types/product'

export async function getProducts(filters: ProductFilters = {}): Promise<ProductsResponse> {
  const { data } = await apiClient.get<ProductsResponse>('/produits', { params: filters })
  return data
}

export async function getProduct(id: number): Promise<Product> {
  const { data } = await apiClient.get<Product>(`/produits/${id}`)
  return data
}

export async function getSimilarProducts(id: number): Promise<SimilarProduct[]> {
  const { data } = await apiClient.get<SimilarProduct[]>(`/produits/${id}/similar`)
  return data
}

export async function deleteProduct(id: number): Promise<void> {
  await apiClient.delete(`/produits/${id}`)
}

export async function createProduct(payload: any, imageFile?: File): Promise<{ id: number; message: string }> {
  const formData = new FormData()
  formData.append('data', JSON.stringify(payload))
  if (imageFile) formData.append('image', imageFile)
  const { data } = await apiClient.post('/produits', formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return data
}

export async function updateProduct(id: number, payload: any, imageFile?: File): Promise<{ message: string }> {
  const formData = new FormData()
  formData.append('data', JSON.stringify(payload))
  if (imageFile) formData.append('image', imageFile)
  const { data } = await apiClient.put(`/produits/${id}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' }
  })
  return data
}

export async function getLinkedProducts(id: number): Promise<LinkedProduct[]> {
  const { data } = await apiClient.get<LinkedProduct[]>(`/produits/${id}/linked`)
  return data
}

export async function getLinkCandidates(
  id: number,
  params: { search?: string; fournisseur_id?: number } = {}
): Promise<LinkCandidate[]> {
  const { data } = await apiClient.get<LinkCandidate[]>(`/produits/${id}/link-candidates`, { params })
  return data
}

export async function linkProducts(id: number, target_product_ids: number[]): Promise<{ message: string; group_id: number; linked_count: number }> {
  const { data } = await apiClient.post(`/produits/${id}/link`, { target_product_ids })
  return data
}

export async function unlinkProduct(id: number, target_id?: number): Promise<{ message: string }> {
  const { data } = await apiClient.post(`/produits/${id}/unlink`, target_id ? { target_id } : {})
  return data
}

export function getProductImageUrl(id: number): string {
  return `/api/produits/${id}/image`
}
