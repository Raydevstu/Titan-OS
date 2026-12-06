import * as ContextMenuPrimitive from '@radix-ui/react-context-menu';
import type { ReactNode } from 'react';
import { cn } from '../utils';

export interface ContextMenuProps {
  trigger: ReactNode;
  items: ReadonlyArray<
    | { type: 'item'; id: string; label: string; onSelect: () => void; disabled?: boolean; danger?: boolean }
    | { type: 'separator' }
  >;
  align?: 'start' | 'center' | 'end';
  className?: string;
}

/**
 * Right-click context menu used by the dock, tabs and panes.
 * Built on Radix ContextMenu: left clicks pass through to the trigger,
 * the menu opens on right click / long press (shadcn pattern).
 */
export function ContextMenu({ trigger, items, align = 'start', className }: ContextMenuProps) {
  return (
    <ContextMenuPrimitive.Root>
      <ContextMenuPrimitive.Trigger asChild>{trigger}</ContextMenuPrimitive.Trigger>
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Content
          align={align}
          sideOffset={6}
          className={cn(
            'z-50 min-w-40 overflow-hidden rounded-lg border border-border bg-popover p-1 text-popover-foreground shadow-xl',
            className,
          )}
        >
          {items.map((item) =>
            item.type === 'separator' ? (
              <ContextMenuPrimitive.Separator
                key={`sep-${items.indexOf(item)}`}
                className="my-1 h-px bg-border"
              />
            ) : (
              <ContextMenuPrimitive.Item
                key={item.id}
                disabled={item.disabled}
                onSelect={item.onSelect}
                className={cn(
                  'flex cursor-default select-none items-center rounded-md px-2 py-1.5 text-xs outline-none transition-colors focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
                  item.danger && 'text-destructive focus:bg-destructive/10 focus:text-destructive',
                )}
              >
                {item.label}
              </ContextMenuPrimitive.Item>
            ),
          )}
        </ContextMenuPrimitive.Content>
      </ContextMenuPrimitive.Portal>
    </ContextMenuPrimitive.Root>
  );
}
