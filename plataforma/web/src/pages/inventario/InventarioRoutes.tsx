// Módulo de inventario: existencias (con ajustes y kardex) y transferencias.
import { Navigate, Route, Routes } from 'react-router-dom';
import { NotFoundPage } from '../StatusPages';
import { ExistenciasPage } from './ExistenciasPage';
import { TransferenciasPage } from './TransferenciasPage';

export function InventarioRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="existencias" replace />} />
      <Route path="existencias" element={<ExistenciasPage />} />
      <Route path="transferencias" element={<TransferenciasPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
