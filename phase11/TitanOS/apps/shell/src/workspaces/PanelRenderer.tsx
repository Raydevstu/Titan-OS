import { Fragment } from 'react';
import { Panel, PanelGroup, PanelResizeHandle } from 'react-resizable-panels';
import type { PanelNode } from '@titan/types';
import { useWindowStore } from '@titan/state';
import { PaneView } from './PaneView';

/**
 * PanelRenderer - recursive split panel renderer (002 section 10 /
 * 008 section 14). Splits map to react-resizable-panels groups; panes
 * host tab groups through PaneView. Resize ratios persist through
 * setPaneSizes on every layout change.
 */
export function PanelRenderer({ node }: { node: PanelNode }) {
  if (node.type === 'pane') {
    return <PaneView pane={node} />;
  }
  return <SplitView node={node} />;
}

function SplitView({ node }: { node: Extract<PanelNode, { type: 'split' }> }) {
  const setPaneSizes = useWindowStore((state) => state.setPaneSizes);
  // TitanOS directions map onto react-resizable-panels: row = horizontal,
  // column = vertical (002 section 10).
  const direction = node.direction === 'row' ? 'horizontal' : 'vertical';

  return (
    <PanelGroup
      direction={direction}
      onLayout={(sizes: number[]) => {
        setPaneSizes(node.id, sizes);
      }}
      className="h-full w-full"
    >
      {node.children.map((child, index) => (
        <Fragment key={child.id}>
          {index > 0 ? (
            <PanelResizeHandle className="w-1 bg-transparent transition-colors hover:bg-primary/40 data-[resize-handle-state=drag]:bg-primary/70" />
          ) : null}
          <Panel order={index} className="min-h-0 min-w-0">
            <PanelRenderer node={child} />
          </Panel>
        </Fragment>
      ))}
    </PanelGroup>
  );
}
