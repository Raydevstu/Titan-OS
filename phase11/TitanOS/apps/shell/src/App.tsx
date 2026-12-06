import { useEffect } from 'react';
import { useShellStore } from '@titan/state';
import { bootShell } from './bootstrap/boot';
import { ShellLayout } from './layouts/ShellLayout';
import { BootSplash } from './layouts/BootSplash';
import {
  EventProvider,
  NotificationProvider,
  QueryProvider,
  ThemeProvider,
  WorkspaceProvider,
} from './providers';

/**
 * TitanShell root (008-Core-Shell-Implementation-Spec section 5).
 * Boot sequence runs once; the shell renders after the ready state.
 */
export function App() {
  const initialized = useShellStore((state) => state.initialized);
  const bootStage = useShellStore((state) => state.bootStage);
  const bootStatus = useShellStore((state) => state.status);

  useEffect(() => {
    void bootShell();
  }, []);

  if (!initialized) {
    return <BootSplash stage={bootStage} status={bootStatus} />;
  }

  return (
    <QueryProvider>
      <ThemeProvider>
        <EventProvider>
          <WorkspaceProvider>
            <NotificationProvider>
              <ShellLayout />
            </NotificationProvider>
          </WorkspaceProvider>
        </EventProvider>
      </ThemeProvider>
    </QueryProvider>
  );
}
