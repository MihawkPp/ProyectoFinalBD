import { Link } from 'react-router-dom';
import { ArrowRight, CalendarDays } from 'lucide-react';
import { formatDate } from '@empresa/shared/format';
import { useAuth } from '@/lib/auth';
import { navPara, ROL_LABEL } from '@/lib/nav';
import { nombreSede, useSedes } from '@/lib/catalogo';
import { Card } from '@/components/ui/primitives';
import { puede } from '@empresa/shared/permissions';
import { Dashboard } from './Dashboard';

const CORTE = import.meta.env.VITE_REPORT_CUTOFF_DATE ?? '2026-10-31';

/** Inicio: tablero de indicadores (roles con acceso a reportes) y accesos a los módulos del rol. */
export function HomePage() {
  const { usuario, sedeSeleccionada } = useAuth();
  const sedes = useSedes();
  if (!usuario) return null;
  const modulos = navPara(usuario.rol).filter((m) => m.id !== 'dashboard' && m.id !== 'perfil');
  const sede = nombreSede(sedes.data, sedeSeleccionada);
  const tablero = puede(usuario.rol, 'reportes', 'leer');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-[22px] font-semibold tracking-tight">Hola, {usuario.nombre.split(' - ')[0]}</h1>
          <p className="text-sm text-fg-muted">
            {ROL_LABEL[usuario.rol]} · {sede}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-surface px-2.5 py-1 text-[12.5px] text-fg-muted">
          <CalendarDays className="size-3.5" aria-hidden /> Fecha de corte: {formatDate(CORTE)}
        </span>
      </div>

      {tablero ? (
        <section aria-label="Tablero de indicadores">
          <Dashboard />
        </section>
      ) : null}

      <section aria-labelledby="modulos">
        <h2 id="modulos" className="mb-3 text-[13px] font-medium uppercase tracking-wider text-fg-subtle">
          Sus módulos
        </h2>
        <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {modulos.map((m) => (
            <li key={m.id}>
              <Link to={m.path} className="group block h-full">
                <Card className="flex h-full items-start gap-4 p-5 transition-shadow group-hover:shadow-md">
                  <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent-soft text-accent">
                    <m.icon className="size-5" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1 font-medium">
                      {m.label}
                      <ArrowRight
                        className="size-3.5 opacity-0 transition-opacity group-hover:opacity-100"
                        aria-hidden
                      />
                    </span>
                    <span className="mt-0.5 block text-[13px] text-fg-muted">{m.descripcion}</span>
                  </span>
                </Card>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
