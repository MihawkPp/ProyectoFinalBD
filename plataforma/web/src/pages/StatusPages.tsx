import { Link, useLocation } from 'react-router-dom';
import { Compass, Construction, ShieldX } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { NAV } from '@/lib/nav';

function Estado({
  icon: Icon,
  codigo,
  titulo,
  texto,
}: {
  icon: typeof ShieldX;
  codigo?: string;
  titulo: string;
  texto: string;
}) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-20 text-center">
      <span className="grid size-14 place-items-center rounded-2xl bg-surface-2 text-fg-muted">
        <Icon className="size-7" aria-hidden />
      </span>
      {codigo && <p className="mt-5 text-[13px] font-semibold tracking-wider text-accent">{codigo}</p>}
      <h1 className="mt-1 text-xl font-semibold tracking-tight">{titulo}</h1>
      <p className="mt-2 text-sm text-fg-muted">{texto}</p>
      <Button asChild variant="secondary" className="mt-6">
        <Link to="/">Volver al inicio</Link>
      </Button>
    </div>
  );
}

export function ForbiddenPage() {
  return (
    <Estado
      icon={ShieldX}
      codigo="403"
      titulo="No tiene acceso a esta sección"
      texto="Su rol no incluye este módulo. Si cree que es un error, pida al administrador que revise sus permisos."
    />
  );
}

export function NotFoundPage() {
  return (
    <Estado
      icon={Compass}
      codigo="404"
      titulo="Página no encontrada"
      texto="La dirección no existe o fue movida."
    />
  );
}

/** Marcador de los módulos que se construyen en las fases 2 a 6. */
export function ModulePlaceholder() {
  const { pathname } = useLocation();
  const modulo = [...NAV]
    .sort((a, b) => b.path.length - a.path.length)
    .find((n) => n.path !== '/' && pathname.startsWith(n.path));
  const hijo = modulo?.hijos?.find((h) => h.path === pathname);
  return (
    <div>
      <h1 className="text-[22px] font-semibold tracking-tight">{hijo?.label ?? modulo?.label}</h1>
      <p className="text-sm text-fg-muted">{modulo?.descripcion}</p>
      <div className="mt-6 rounded-xl border border-dashed border-border-strong">
        <Estado
          icon={Construction}
          titulo="Módulo en construcción"
          texto="Esta sección se habilita en una próxima fase del proyecto."
        />
      </div>
    </div>
  );
}
