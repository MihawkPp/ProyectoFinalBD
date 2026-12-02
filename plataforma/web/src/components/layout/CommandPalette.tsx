import { Command } from 'cmdk';
import * as Dialog from '@radix-ui/react-dialog';
import { useNavigate } from 'react-router-dom';
import { CornerDownLeft, Search } from 'lucide-react';
import { useAuth } from '@/lib/auth';
import { navPara } from '@/lib/nav';

export function CommandPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { usuario } = useAuth();
  const navigate = useNavigate();
  if (!usuario) return null;
  const items = navPara(usuario.rol);
  const go = (path: string) => {
    onOpenChange(false);
    navigate(path);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 backdrop-blur-[2px]" />
        <Dialog.Content
          className="fixed left-1/2 top-[15%] z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 overflow-hidden rounded-xl border border-border bg-surface shadow-md"
          aria-describedby={undefined}
        >
          <Dialog.Title className="sr-only">Buscar</Dialog.Title>
          <Command label="Buscar" loop>
            <div className="flex items-center gap-2 border-b border-border px-4">
              <Search className="size-4 text-fg-subtle" aria-hidden />
              <Command.Input
                autoFocus
                placeholder="Buscar módulos y secciones…"
                className="h-12 flex-1 bg-transparent text-sm outline-none placeholder:text-fg-subtle"
              />
            </div>
            <Command.List className="max-h-80 overflow-y-auto p-2">
              <Command.Empty className="px-3 py-6 text-center text-sm text-fg-muted">
                Sin resultados.
              </Command.Empty>
              <Command.Group
                heading="Módulos"
                className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-[11px] [&_[cmdk-group-heading]]:uppercase [&_[cmdk-group-heading]]:tracking-wider [&_[cmdk-group-heading]]:text-fg-subtle"
              >
                {items.flatMap((i) => [
                  <Command.Item
                    key={i.id}
                    value={`${i.label} ${i.descripcion}`}
                    onSelect={() => go(i.path)}
                    className="flex cursor-default items-center gap-3 rounded-md px-2 py-2 text-sm data-[selected=true]:bg-surface-2"
                  >
                    <i.icon className="size-4 text-fg-muted" aria-hidden />
                    <span className="flex-1">{i.label}</span>
                    <CornerDownLeft className="size-3.5 text-fg-subtle" aria-hidden />
                  </Command.Item>,
                  ...(i.hijos ?? []).map((h) => (
                    <Command.Item
                      key={h.path}
                      value={`${i.label} ${h.label}`}
                      onSelect={() => go(h.path)}
                      className="flex cursor-default items-center gap-3 rounded-md px-2 py-2 pl-9 text-sm text-fg-muted data-[selected=true]:bg-surface-2 data-[selected=true]:text-fg"
                    >
                      {h.label}
                    </Command.Item>
                  )),
                ])}
              </Command.Group>
            </Command.List>
          </Command>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
