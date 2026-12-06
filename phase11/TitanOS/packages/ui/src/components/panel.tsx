import type { HTMLAttributes } from 'react';
import { cn } from '../utils';

/** Bordered surface used for cards, panes and view sections. */
export function Panel({ className, ...props }: HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn('rounded-lg border border-border bg-card text-card-foreground', className)}
      {...props}
    />
  );
}

/** Panel header with title, optional description and trailing content. */
export function PanelHeader({
  title,
  description,
  trailing,
  className,
}: {
  title: string;
  description?: string;
  trailing?: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn('flex items-center justify-between gap-3 border-b border-border px-4 py-3', className)}>
      <div className="min-w-0">
        <h3 className="truncate text-sm font-semibold">{title}</h3>
        {description ? <p className="mt-0.5 truncate text-xs text-muted-foreground">{description}</p> : null}
      </div>
      {trailing}
    </div>
  );
}
