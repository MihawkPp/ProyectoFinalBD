import { useEffect, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router-dom';
import * as Dialog from '@radix-ui/react-dialog';
import * as Tooltip from '@radix-ui/react-tooltip';
import { ChevronRight, Loader2 } from 'lucide-react';
import { onSlow } from '@/lib/api';
import { NAV } from '@/lib/nav';
import { cn } from '@/lib/utils';
import { Sidebar } from './Sidebar';
import { Header } from './Header';
import { CommandPalette } from './CommandPalette';
import { AsistenteWidget } from '@/components/asistente/AsistenteWidget';

const KEY = 'menu-contraido';

export function AppLayout() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem(KEY) === '1');
  const [mobileOpen, setMobileOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [slow, setSlow] = useState(false);

  useEffect(() => onSlow(setSlow), []);
  useEffect(() => localStorage.setItem(KEY, collapsed ? '1' : '0'), [collapsed]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((v) => !v);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <Tooltip.Provider>
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-surface focus:px-3 focus:py-2 focus:shadow-md"
      >
        Saltar al contenido
      </a>
      <div className="flex min-h-dvh">
        <aside
          className={cn(
            'sticky top-0 hidden h-dvh shrink-0 border-r border-border bg-surface transition-[width] duration-200 lg:block',
            collapsed ? 'w-[68px]' : 'w-60',
          )}
        >
          <Sidebar collapsed={collapsed} onToggle={() => setCollapsed((v) => !v)} />
        </aside>

        <Dialog.Root open={mobileOpen} onOpenChange={setMobileOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40 lg:hidden" />
            <Dialog.Content
              className="fixed inset-y-0 left-0 z-50 w-64 border-r border-border bg-surface shadow-md lg:hidden"
              aria-describedby={undefined}
            >
              <Dialog.Title className="sr-only">Menú</Dialog.Title>
              <Sidebar collapsed={false} onToggle={() => undefined} onNavigate={() => setMobileOpen(false)} />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>

        <div className="flex min-w-0 flex-1 flex-col">
          <Header onOpenMenu={() => setMobileOpen(true)} onOpenSearch={() => setSearchOpen(true)} />
          {slow && (
            <div
              role="status"
              className="flex items-center justify-center gap-2 border-b border-border bg-info-soft px-4 py-1.5 text-[13px] text-info"
            >
              <Loader2 className="size-3.5 animate-spin" aria-hidden /> Conectando con la base de datos…
            </div>
          )}
          <main id="contenido" className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 lg:px-8">
            <Breadcrumbs />
            <Outlet />
          </main>
        </div>
      </div>
      <CommandPalette open={searchOpen} onOpenChange={setSearchOpen} />
      <AsistenteWidget />
    </Tooltip.Provider>
  );
}

function Breadcrumbs() {
  const { pathname } = useLocation();
  if (pathname === '/') return null;
  const parts = pathname.split('/').filter(Boolean);
  const crumbs = parts.map((_, i) => {
    const path = '/' + parts.slice(0, i + 1).join('/');
    const item = NAV.find((n) => n.path === path);
    const hijo = NAV.flatMap((n) => n.hijos ?? []).find((h) => h.path === path);
    return { path, label: item?.label ?? hijo?.label ?? decodeURIComponent(parts[i]!) };
  });
  return (
    <nav aria-label="Migas de pan" className="mb-4">
      <ol className="flex flex-wrap items-center gap-1 text-[13px] text-fg-muted">
        <li>
          <Link to="/" className="hover:text-fg">
            Inicio
          </Link>
        </li>
        {crumbs.map((c, i) => (
          <li key={c.path} className="flex items-center gap-1">
            <ChevronRight className="size-3.5 text-fg-subtle" aria-hidden />
            {i === crumbs.length - 1 ? (
              <span aria-current="page" className="text-fg">
                {c.label}
              </span>
            ) : (
              <Link to={c.path} className="hover:text-fg">
                {c.label}
              </Link>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
