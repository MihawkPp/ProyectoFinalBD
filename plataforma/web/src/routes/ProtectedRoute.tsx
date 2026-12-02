import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { puedeVer } from '@/lib/nav';
import { Skeleton } from '@/components/ui/primitives';
import { ForbiddenPage } from '@/pages/StatusPages';

/** Exige sesión. La autorización real la aplican el gateway y cada servicio; aquí solo se oculta lo no permitido. */
export function RequireAuth() {
  const { estado } = useAuth();
  const location = useLocation();
  if (estado === 'cargando') {
    return (
      <div
        className="flex min-h-dvh items-center justify-center"
        aria-busy="true"
        aria-label="Cargando sesión"
      >
        <div className="w-64 space-y-3">
          <Skeleton className="h-4 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-1/2" />
        </div>
      </div>
    );
  }
  if (estado === 'anonimo')
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />;
  return <Outlet />;
}

/** Muestra 403 si el rol no incluye el módulo de la ruta actual. */
export function RequireModule() {
  const { usuario } = useAuth();
  const { pathname } = useLocation();
  if (usuario && !puedeVer(usuario.rol, pathname)) return <ForbiddenPage />;
  return <Outlet />;
}
