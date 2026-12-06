import { describe, expect, it, vi } from 'vitest';
import { NotificationCenterService } from './service';

describe('NotificationCenterService', () => {
  it('creates validated notifications with ids and timestamps', () => {
    const service = new NotificationCenterService();
    const notification = service.create({
      title: 'Saved',
      description: 'Workspace stored',
      type: 'success',
      source: 'workspace-service',
    });
    expect(notification.id.length).toBeGreaterThan(0);
    expect(notification.read).toBe(false);
    expect(service.list()).toHaveLength(1);
    expect(service.unreadCount()).toBe(1);
  });

  it('rejects invalid input', () => {
    const service = new NotificationCenterService();
    expect(() =>
      service.create({ title: '', description: 'x', type: 'info', source: 's' }),
    ).toThrow();
    expect(() => new NotificationCenterService(0)).toThrow();
  });

  it('supports read state and filtering', () => {
    const service = new NotificationCenterService();
    const a = service.create({ title: 'A', description: 'a', type: 'info', source: 's' });
    service.create({ title: 'B', description: 'b', type: 'error', source: 's' });
    service.markRead(a.id);
    expect(service.unreadCount()).toBe(1);
    expect(service.list({ unreadOnly: true }).map((entry) => entry.title)).toEqual(['B']);
    expect(service.list({ type: 'error' }).map((entry) => entry.title)).toEqual(['B']);
    service.markAllRead();
    expect(service.unreadCount()).toBe(0);
  });

  it('caps history and clears on demand', () => {
    const service = new NotificationCenterService(3);
    for (let index = 0; index < 5; index += 1) {
      service.create({ title: `N${index}`, description: 'd', type: 'info', source: 's' });
    }
    expect(service.list()).toHaveLength(3);
    expect(service.list().at(-1)?.title).toBe('N2');
    service.clear();
    expect(service.list()).toHaveLength(0);
  });

  it('notifies subscribers on every mutation', () => {
    const service = new NotificationCenterService();
    const listener = vi.fn();
    const unsubscribe = service.subscribe(listener);
    service.create({ title: 'A', description: 'a', type: 'info', source: 's' });
    service.markAllRead();
    service.clear();
    expect(listener).toHaveBeenCalledTimes(3);
    unsubscribe();
    service.create({ title: 'B', description: 'b', type: 'info', source: 's' });
    expect(listener).toHaveBeenCalledTimes(3);
  });
});
