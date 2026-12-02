// Módulo de compras: órdenes (con recepciones) y compras pendientes.
import { Navigate, Route, Routes } from 'react-router-dom';
import { NotFoundPage } from '../StatusPages';
import { OrdenesPage } from './OrdenesPage';
import { PendientesPage } from './PendientesPage';

export function ComprasRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="ordenes" replace />} />
      <Route path="ordenes" element={<OrdenesPage />} />
      <Route path="pendientes" element={<PendientesPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
