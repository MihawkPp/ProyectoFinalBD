import { Bell, Bird, Building2, LogOut, Menu, Monitor, Moon, Search, Sun, UserCircle } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { esAlcanceGlobal } from '@empresa/shared/permissions';
import { useAuth } from '@/lib/auth';
import { useTheme, type Tema } from '@/lib/theme';
import { ROL_LABEL } from '@/lib/nav';
import { nombreSede, useSedes } from '@/lib/catalogo';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/primitives';
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownLabel,
  DropdownRadioGroup,
  DropdownRadioItem,
  DropdownSeparator,
  DropdownTrigger,
} from '@/components/ui/dropdown';

export function Header({ onOpenMenu, onOpenSearch }: { onOpenMenu: () => void; onOpenSearch: () => void }) {
  const { usuario, logout, sedeSeleccionada, setSedeSeleccionada } = useAuth();
  const { tema, setTema } = useTheme();
  const navigate = useNavigate();
  const sedes = useSedes();
  if (!usuario) return null;
  const global = esAlcanceGlobal(usuario.rol);
  const sedeNombre = (id: number | null) => nombreSede(sedes.data, id);
  const iniciales = (usuario.nombre.split(' - ')[0] ?? usuario.nombre)
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-surface/85 px-4 backdrop-blur lg:px-6">
      <div className="marca-franja pointer-events-none absolute inset-x-0 -bottom-px h-[3px]" aria-hidden />
      <Button variant="ghost" size="icon" className="lg:hidden" onClick={onOpenMenu} aria-label="Abrir menú">
        <Menu className="size-5" />
      </Button>

      <button
        type="button"
        onClick={onOpenSearch}
        className="flex h-9 w-full max-w-sm items-center gap-2 rounded-md border border-border bg-surface-2 px-3 text-[13px] text-fg-subtle transition-colors hover:border-border-strong"
        aria-label="Buscar (Ctrl+K)"
      >
        <Search className="size-4" aria-hidden />
        <span className="flex-1 text-left">Buscar módulos, acciones…</span>
        <Kbd className="hidden sm:inline-flex">Ctrl K</Kbd>
      </button>

      <div className="ml-auto flex items-center gap-1.5">
        {global ? (
          <Dropdown>
            <DropdownTrigger asChild>
              <Button
                variant="secondary"
                size="sm"
                className="hidden md:inline-flex"
                aria-label="Seleccionar sede"
              >
                <Building2 className="text-fg-muted" />
                {sedeNombre(sedeSeleccionada)}
              </Button>
            </DropdownTrigger>
            <DropdownContent align="end">
              <DropdownLabel>Alcance de la vista</DropdownLabel>
              <DropdownRadioGroup
                value={String(sedeSeleccionada ?? 'todas')}
                onValueChange={(v) => setSedeSeleccionada(v === 'todas' ? null : Number(v))}
              >
                <DropdownRadioItem value="todas">Todas las sedes</DropdownRadioItem>
                {(sedes.data ?? []).map((s) => (
                  <DropdownRadioItem key={s.id_sede} value={String(s.id_sede)}>
                    {s.nombre}
                  </DropdownRadioItem>
                ))}
              </DropdownRadioGroup>
            </DropdownContent>
          </Dropdown>
        ) : (
          <span
            className="hidden items-center gap-1.5 rounded-md px-2 text-[13px] text-fg-muted md:inline-flex"
            title="Su alcance está limitado a su sede"
          >
            <Building2 className="size-4" aria-hidden /> {sedeNombre(usuario.id_sede)}
          </span>
        )}

        <Dropdown>
          <DropdownTrigger asChild>
            <Button variant="ghost" size="icon" aria-label="Notificaciones">
              <Bell className="size-[18px]" />
            </Button>
          </DropdownTrigger>
          <DropdownContent align="end" className="w-72">
            <DropdownLabel>Notificaciones</DropdownLabel>
            <p className="px-2 pb-3 pt-1 text-[13px] text-fg-muted">No hay notificaciones nuevas.</p>
          </DropdownContent>
        </Dropdown>

        <Dropdown>
          <DropdownTrigger asChild>
            <button
              type="button"
              className="ml-1 flex items-center gap-2.5 rounded-md py-1 pl-1 pr-2 hover:bg-surface-2"
              aria-label={`Menú de usuario: ${usuario.nombre}`}
            >
              <span className="grid size-8 place-items-center rounded-full bg-accent-soft text-[12px] font-semibold text-accent">
                {iniciales || 'U'}
              </span>
              <span className="hidden text-left leading-tight sm:block">
                <span className="block text-[13px] font-medium">{usuario.nombre}</span>
                <span className="block text-[11.5px] text-fg-muted">{ROL_LABEL[usuario.rol]}</span>
              </span>
            </button>
          </DropdownTrigger>
          <DropdownContent align="end" className="w-60">
            <DropdownLabel>
              <span className="block font-medium text-fg">{usuario.nombre_usuario}</span>
              {ROL_LABEL[usuario.rol]} · {sedeNombre(usuario.id_sede)}
            </DropdownLabel>
            <DropdownSeparator />
            <DropdownItem onSelect={() => navigate('/perfil')}>
              <UserCircle /> Mi perfil
            </DropdownItem>
            <DropdownSeparator />
            <DropdownLabel>Tema</DropdownLabel>
            <DropdownRadioGroup value={tema} onValueChange={(v) => setTema(v as Tema)}>
              <DropdownRadioItem value="claro">
                <Sun className="mr-2 size-4 text-fg-muted" /> Claro
              </DropdownRadioItem>
              <DropdownRadioItem value="oscuro">
                <Moon className="mr-2 size-4 text-fg-muted" /> Oscuro
              </DropdownRadioItem>
              <DropdownRadioItem value="sistema">
                <Monitor className="mr-2 size-4 text-fg-muted" /> Según el sistema
              </DropdownRadioItem>
              <DropdownRadioItem value="lara">
                <Bird className="mr-2 size-4 text-fg-muted" /> Lara
              </DropdownRadioItem>
            </DropdownRadioGroup>
            <DropdownSeparator />
            <DropdownItem
              onSelect={() => {
                void logout().then(() => navigate('/login', { replace: true }));
              }}
            >
              <LogOut /> Cerrar sesión
            </DropdownItem>
          </DropdownContent>
        </Dropdown>
      </div>
    </header>
  );
}
