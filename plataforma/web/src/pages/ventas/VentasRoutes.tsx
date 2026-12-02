// Módulo de ventas: pedidos (con pagos) y devoluciones.
import { Navigate, Route, Routes } from 'react-router-dom';
import { NotFoundPage } from '../StatusPages';
import { PedidosPage } from './PedidosPage';
import { DevolucionesPage } from './DevolucionesPage';

export function VentasRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="pedidos" replace />} />
      <Route path="pedidos" element={<PedidosPage />} />
      <Route path="devoluciones" element={<DevolucionesPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
