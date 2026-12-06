import { useLayoutEffect, useRef, useState } from 'react';
import { useWindowStore } from '@titan/state';
import { WindowFrame } from './WindowFrame';

/**
 * FloatingLayer - renders floating windows in z-order
 * (002 section 6 / 008 section 10 floating views). The layer measures the
 * workspace area to clamp window movement inside its bounds.
 */
export function FloatingLayer() {
  const floatingWindows = useWindowStore((state) => state.floatingWindows);
  const zOrder = useWindowStore((state) => state.zOrder);
  const containerRef = useRef<HTMLDivElement>(null);
  const [areaSize, setAreaSize] = useState({ width: 0, height: 0 });

  useLayoutEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const observer = new ResizeObserver((entries) => {
      const rect = entries[0]?.contentRect;
      if (rect) {
        setAreaSize({ width: rect.width, height: rect.height });
      }
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  if (floatingWindows.length === 0) return null;

  return (
    <div ref={containerRef} className="pointer-events-none absolute inset-0" aria-label="Floating windows">
      {floatingWindows.map((window) => (
        <div key={window.id} className="pointer-events-auto contents">
          <WindowFrame
            window={window}
            zIndex={zOrder.indexOf(window.id) + 1}
            areaSize={areaSize}
          />
        </div>
      ))}
    </div>
  );
}
