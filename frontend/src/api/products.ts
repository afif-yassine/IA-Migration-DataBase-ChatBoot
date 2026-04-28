import apiClient from './client'
import type { Product, ProductsResponse, ProductFilters } from '../types/product'

export async function getProducts(filters: ProductFilters = {}): Promise<ProductsResponse> {
  const { data } = await apiClient.get<ProductsResponse>('/produits', { params: filters })
  return data
}

export async function getProduct(id: number): Promise<Product> {
  const { data } = await apiClient.get<Product>(`/produits/${id}`)
  return data
}

export async function deleteProduct(id: number): Promise<void> {
  await apiClient.delete(`/produits/${id}`)
}

export function getProductImageUrl(id: number): string {
  return `/api/produits/${id}/image`
}
