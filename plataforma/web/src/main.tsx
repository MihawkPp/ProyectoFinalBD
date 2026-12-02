import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Toaster } from 'sonner';
import './styles/index.css';
import { ThemeProvider, useTheme } from './lib/theme';
import { AuthProvider } from './lib/auth';
import { ApiError } from './lib/api';
import { AppLayout } from './components/layout/AppLayout';
import { RequireAuth, RequireModule } from './routes/ProtectedRoute';
import { LoginPage } from './pages/LoginPage';
import { HomePage } from './pages/HomePage';
import { ProfilePage } from './pages/ProfilePage';
import { NotFoundPage } from './pages/StatusPages';
import { CatalogoRoutes } from './pages/catalogo/CatalogoPages';
import { InventarioRoutes } from './pages/inventario/InventarioRoutes';
import { ComprasRoutes } from './pages/compras/ComprasRoutes';
import { VentasRoutes } from './pages/ventas/VentasRoutes';
import { ReportesRoutes } from './pages/reportes/ReportesRoutes';
import { AdministracionRoutes } from './pages/administracion/AdministracionRoutes';

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // No reintentar errores de cliente (4xx); sí errores transitorios (base despertando).
      retry: (count, e) => !(e instanceof ApiError && e.status >= 400 && e.status < 500) && count < 2,
    },
  },
});

function ThemedToaster() {
  const { oscuro } = useTheme();
  return <Toaster position="bottom-right" theme={oscuro ? 'dark' : 'light'} richColors closeButton />;
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ThemeProvider>
      <QueryClientProvider client={queryClient}>
        <BrowserRouter>
          <AuthProvider>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route element={<RequireAuth />}>
                <Route element={<AppLayout />}>
                  <Route index element={<HomePage />} />
                  <Route path="perfil" element={<ProfilePage />} />
                  <Route element={<RequireModule />}>
                    <Route path="catalogo/*" element={<CatalogoRoutes />} />
                    <Route path="inventario/*" element={<InventarioRoutes />} />
                    <Route path="compras/*" element={<ComprasRoutes />} />
                    <Route path="ventas/*" element={<VentasRoutes />} />
                    <Route path="reportes/*" element={<ReportesRoutes />} />
                    <Route path="administracion/*" element={<AdministracionRoutes />} />
                  </Route>
                  <Route path="*" element={<NotFoundPage />} />
                </Route>
              </Route>
            </Routes>
          </AuthProvider>
        </BrowserRouter>
        <ThemedToaster />
      </QueryClientProvider>
    </ThemeProvider>
  </StrictMode>,
);
