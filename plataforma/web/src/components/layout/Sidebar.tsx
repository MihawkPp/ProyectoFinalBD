import { NavLink, useLocation } from 'react-router-dom';
import { ChevronsLeft, ChevronsRight } from 'lucide-react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { useAuth } from '@/lib/auth';
import { useTheme } from '@/lib/theme';
import { navPara, type NavItem } from '@/lib/nav';
import { cn } from '@/lib/utils';

const GRUPOS: { id: NavItem['grupo']; label: string }[] = [
  { id: 'general', label: '' },
  { id: 'operacion', label: 'Operación' },
  { id: 'analisis', label: 'Análisis' },
  { id: 'sistema', label: 'Sistema' },
];

export function Sidebar({
  collapsed,
  onToggle,
  onNavigate,
}: {
  collapsed: boolean;
  onToggle: () => void;
  onNavigate?: () => void;
}) {
  const { usuario } = useAuth();
  const { pathname } = useLocation();
  const lara = useTheme().tema === 'lara';
  if (!usuario) return null;
  const items = navPara(usuario.rol);

  return (
    <nav aria-label="Navegación principal" className="flex h-full flex-col">
      <div
        className={cn(
          'flex h-14 items-center gap-2.5 border-b border-border px-4',
          collapsed && 'justify-center px-0',
        )}
      >
        {lara ? (
          <img
            src="/marca/lara-guacamayo.webp"
            alt=""
            width={128}
            height={128}
            className="size-9 shrink-0 object-contain"
          />
        ) : (
          <div className="grid size-8 shrink-0 place-items-center rounded-lg bg-accent text-accent-fg">
            <svg viewBox="0 0 32 32" className="size-5" aria-hidden>
              <path
                d="M9 22V10h9a4 4 0 0 1 0 8h-5"
                stroke="currentColor"
                strokeWidth="2.8"
                fill="none"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </div>
        )}
        {!collapsed && (
          <div className="leading-tight">
            <p className="text-[13.5px] font-semibold">{lara ? 'Lara' : 'Plataforma'}</p>
            <p className="text-[11.5px] text-fg-muted">
              {lara ? 'Alegría al mejor precio' : 'Gestión empresarial'}
            </p>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-2.5 py-3">
        {GRUPOS.map((g) => {
          const grupo = items.filter((i) => i.grupo === g.id);
          if (!grupo.length) return null;
          return (
            <div key={g.id} className="mb-3">
              {g.label && !collapsed && (
                <p className="px-2.5 pb-1 pt-2 text-[11px] font-medium uppercase tracking-wider text-fg-subtle">
                  {g.label}
                </p>
              )}
              <ul className="space-y-0.5">
                {grupo.map((item) => {
                  const active = item.path === '/' ? pathname === '/' : pathname.startsWith(item.path);
                  const link = (
                    <NavLink
                      to={item.path}
                      onClick={onNavigate}
                      aria-current={active ? 'page' : undefined}
                      className={cn(
                        'flex h-9 items-center gap-2.5 rounded-md px-2.5 text-[13.5px] font-medium text-fg-muted transition-colors hover:bg-surface-2 hover:text-fg',
                        active && 'bg-accent-soft text-accent hover:bg-accent-soft hover:text-accent',
                        collapsed && 'justify-center px-0',
                      )}
                    >
                      <item.icon className="size-[18px] shrink-0" aria-hidden />
                      {!collapsed && <span>{item.label}</span>}
                      {collapsed && <span className="sr-only">{item.label}</span>}
                    </NavLink>
                  );
                  return (
                    <li key={item.id}>
                      {collapsed ? (
                        <Tooltip.Root delayDuration={150}>
                          <Tooltip.Trigger asChild>{link}</Tooltip.Trigger>
                          <Tooltip.Portal>
                            <Tooltip.Content
                              side="right"
                              sideOffset={8}
                              className="z-50 rounded-md bg-fg px-2 py-1 text-[12px] text-bg shadow-md"
                            >
                              {item.label}
                            </Tooltip.Content>
                          </Tooltip.Portal>
                        </Tooltip.Root>
                      ) : (
                        link
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          );
        })}
      </div>

      <div className="hidden border-t border-border p-2.5 lg:block">
        <button
          type="button"
          onClick={onToggle}
          className={cn(
            'flex h-8 w-full items-center gap-2 rounded-md px-2.5 text-[13px] text-fg-muted hover:bg-surface-2',
            collapsed && 'justify-center px-0',
          )}
          aria-label={collapsed ? 'Expandir menú' : 'Contraer menú'}
        >
          {collapsed ? <ChevronsRight className="size-4" /> : <ChevronsLeft className="size-4" />}
          {!collapsed && 'Contraer'}
        </button>
      </div>
    </nav>
  );
}
