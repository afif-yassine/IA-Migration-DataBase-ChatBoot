import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom'
import AppLayout from './components/layout/AppLayout'
import Dashboard from './pages/Dashboard'
import Products from './pages/Products'
import Suppliers from './pages/Suppliers'
import PacksOffers from './pages/PacksOffers'
import ImportCenter from './pages/ImportCenter'
import ImportSession from './pages/ImportSession'
import Categories from './pages/Categories'
import Reports from './pages/Reports'
import Settings from './pages/Settings'

export default function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<AppLayout />}>
          <Route index element={<Navigate to="/dashboard" replace />} />
          <Route path="dashboard"  element={<Dashboard />} />
          <Route path="products"   element={<Products />} />
          <Route path="suppliers"  element={<Suppliers />} />
          <Route path="packs"      element={<PacksOffers />} />
          <Route path="import"     element={<ImportCenter />} />
          <Route path="import/:id" element={<ImportSession />} />
          <Route path="categories" element={<Categories />} />
          <Route path="reports"    element={<Reports />} />
          <Route path="settings"   element={<Settings />} />
          <Route path="*"          element={<Navigate to="/dashboard" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  )
}
