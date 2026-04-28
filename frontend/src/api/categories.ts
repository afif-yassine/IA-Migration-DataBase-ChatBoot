import apiClient from './client'
import type { Univers } from '../types/category'

export async function getCategoryTree(): Promise<Univers[]> {
  const { data } = await apiClient.get<Univers[]>('/tree')
  return data
}

export async function getUnivers() {
  const { data } = await apiClient.get('/univers')
  return data
}

export async function getFamilles(univers_id?: number) {
  const { data } = await apiClient.get('/familles', {
    params: univers_id ? { univers_id } : {},
  })
  return data
}

export async function getSousFamilles(famille_id?: number) {
  const { data } = await apiClient.get('/sous-familles', {
    params: famille_id ? { famille_id } : {},
  })
  return data
}
