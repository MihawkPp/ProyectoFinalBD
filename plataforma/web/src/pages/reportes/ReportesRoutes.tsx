// Módulo de reportes: las 10 vistas corporativas y el laboratorio de las 20 consultas fijas.
import { Navigate, Route, Routes } from 'react-router-dom';
import { NotFoundPage } from '../StatusPages';
import { VistasPage } from './VistasPage';
import { LaboratorioPage } from './LaboratorioPage';

export function ReportesRoutes() {
  return (
    <Routes>
      <Route index element={<Navigate to="vistas" replace />} />
      <Route path="vistas" element={<VistasPage />} />
      <Route path="laboratorio" element={<LaboratorioPage />} />
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
