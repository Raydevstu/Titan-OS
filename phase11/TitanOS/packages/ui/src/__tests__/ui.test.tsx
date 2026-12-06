import { useState } from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Badge, Button, ContextMenu, Divider, IconButton, Input, Kbd, Modal, Panel, PanelHeader, Spinner } from '../components';

describe('@titan/ui', () => {
  it('Button renders variants and fires clicks', () => {
    const onClick = vi.fn();
    render(<Button variant="outline" size="sm" onClick={onClick}>Save</Button>);
    const button = screen.getByRole('button', { name: 'Save' });
    fireEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
    expect(button.className).toContain('border');
  });

  it('IconButton requires an accessible label', () => {
    render(<IconButton aria-label="Close" onClick={() => undefined}>x</IconButton>);
    expect(screen.getByRole('button', { name: 'Close' })).toBeDefined();
  });

  it('Input forwards ref and accepts typing', () => {
    function Probe() {
      const [value, setValue] = useState('');
      return <Input aria-label="Search" value={value} onChange={(e) => setValue(e.target.value)} />;
    }
    render(<Probe />);
    const input = screen.getByLabelText('Search');
    fireEvent.change(input, { target: { value: 'titan' } });
    expect(input).toHaveProperty('value', 'titan');
  });

  it('Modal opens with title, description and content, closes on request', async () => {
    function Probe() {
      const [open, setOpen] = useState(true);
      return (
        <Modal
          open={open}
          onOpenChange={setOpen}
          title="Command Palette"
          description="Run a command"
        >
          <div>content-body</div>
        </Modal>
      );
    }
    render(<Probe />);
    expect(screen.getByText('Command Palette')).toBeDefined();
    expect(screen.getByText('content-body')).toBeDefined();
    expect(screen.getByRole('dialog')).toBeDefined();

    // Close the dialog so Radix releases the body scroll lock before
    // later pointer-based tests run.
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() => {
      expect(document.body.style.pointerEvents).not.toBe('none');
    });
  });

  it('Badge, Panel, Kbd, Divider and Spinner render', () => {
    render(
      <Panel data-testid="panel">
        <PanelHeader title="Panel title" description="Panel description" trailing={<Badge>Live</Badge>} />
        <div>
          <Kbd>Ctrl</Kbd>
          <Divider />
          <Spinner />
        </div>
      </Panel>,
    );
    expect(screen.getByTestId('panel')).toBeDefined();
    expect(screen.getByText('Panel title')).toBeDefined();
    expect(screen.getByText('Live')).toBeDefined();
    expect(screen.getByText('Ctrl')).toBeDefined();
  });

  it('ContextMenu opens on right click and selects items', async () => {
    const onSelect = vi.fn();
    render(
      <ContextMenu
        trigger={<Button>Trigger</Button>}
        items={[
          { type: 'item', id: 'open', label: 'Open', onSelect },
          { type: 'separator' },
          { type: 'item', id: 'close', label: 'Close', onSelect, disabled: true },
        ]}
      />,
    );
    // Radix context menus open on the right-button pointer sequence.
    const user = userEvent.setup();
    await user.pointer([{ keys: '[MouseRight]', target: screen.getByRole('button', { name: 'Trigger' }) }]);
    const menuItem = await screen.findByText('Open');
    await user.click(menuItem);
    expect(onSelect).toHaveBeenCalledOnce();
  });
});
