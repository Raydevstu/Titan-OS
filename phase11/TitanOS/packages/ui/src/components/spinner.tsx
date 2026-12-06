import { cn } from '../utils';

/** Loading indicator used while apps boot or views stream data. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span
      role="status"
      aria-label="Loading"
      className={cn(
        'inline-block h-4 w-4 animate-spin rounded-full border-2 border-current border-t-transparent text-muted-foreground',
        className,
      )}
    />
  );
}
