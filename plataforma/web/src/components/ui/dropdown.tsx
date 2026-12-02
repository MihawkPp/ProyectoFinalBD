import * as DM from '@radix-ui/react-dropdown-menu';
import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@/lib/utils';

export const Dropdown = DM.Root;
export const DropdownTrigger = DM.Trigger;
export const DropdownSeparator = (p: ComponentPropsWithoutRef<typeof DM.Separator>) => (
  <DM.Separator className="my-1 h-px bg-border" {...p} />
);
export const DropdownLabel = ({ className, ...p }: ComponentPropsWithoutRef<typeof DM.Label>) => (
  <DM.Label className={cn('px-2 py-1.5 text-[12px] text-fg-muted', className)} {...p} />
);

export function DropdownContent({
  className,
  sideOffset = 6,
  ...p
}: ComponentPropsWithoutRef<typeof DM.Content>) {
  return (
    <DM.Portal>
      <DM.Content
        sideOffset={sideOffset}
        className={cn('z-50 min-w-48 rounded-lg border border-border bg-surface p-1 shadow-md', className)}
        {...p}
      />
    </DM.Portal>
  );
}

export function DropdownItem({ className, ...p }: ComponentPropsWithoutRef<typeof DM.Item>) {
  return (
    <DM.Item
      className={cn(
        'flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[highlighted]:bg-surface-2 data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:text-fg-muted',
        className,
      )}
      {...p}
    />
  );
}

export const DropdownRadioGroup = DM.RadioGroup;
export function DropdownRadioItem({
  className,
  children,
  ...p
}: ComponentPropsWithoutRef<typeof DM.RadioItem>) {
  return (
    <DM.RadioItem
      className={cn(
        'relative flex cursor-default select-none items-center rounded-md py-1.5 pl-7 pr-2 text-sm outline-none data-[highlighted]:bg-surface-2',
        className,
      )}
      {...p}
    >
      <DM.ItemIndicator className="absolute left-2.5 size-1.5 rounded-full bg-accent" />
      {children}
    </DM.RadioItem>
  );
}

export function DropdownCheckboxItem({
  className,
  children,
  ...p
}: ComponentPropsWithoutRef<typeof DM.CheckboxItem>) {
  return (
    <DM.CheckboxItem
      className={cn(
        'relative flex cursor-default select-none items-center rounded-md py-1.5 pl-7 pr-2 text-sm outline-none data-[highlighted]:bg-surface-2',
        className,
      )}
      {...p}
    >
      <span className="absolute left-2 grid size-3.5 place-items-center rounded border border-border-strong">
        <DM.ItemIndicator className="size-2 rounded-[2px] bg-accent" />
      </span>
      {children}
    </DM.CheckboxItem>
  );
}
