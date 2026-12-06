import { describe, expect, it, vi } from 'vitest';
import { ConsoleSink, MemorySink } from './sinks';
import { getLogger, LoggerService } from './logger';

describe('LoggerService', () => {
  it('writes entries at or above the minimum level only', () => {
    const service = new LoggerService({ minLevel: 'warn' });
    const log = service.createLogger('shell');
    log.debug('hidden');
    log.info('hidden');
    log.warn('shown');
    log.error('shown');
    log.fatal('shown');
    const entries = service.recentEntries(10);
    expect(entries.map((e) => e.level)).toEqual(['warn', 'error', 'fatal']);
    expect(entries.every((e) => e.module === 'shell')).toBe(true);
  });

  it('logs structured details without losing the message', () => {
    const service = new LoggerService({ minLevel: 'debug' });
    service.createLogger('boot').info('workspace restored', { workspaceId: 'w-1' });
    const entry = service.recentEntries(1)[0];
    expect(entry?.message).toBe('workspace restored');
    expect(entry?.details).toEqual({ workspaceId: 'w-1' });
    expect(entry?.id).toBeGreaterThan(0);
    expect(entry?.timestamp).toBeGreaterThan(0);
  });

  it('survives a broken sink and keeps other sinks receiving entries', () => {
    const boom = {
      id: 'boom',
      write: () => {
        throw new Error('sink failure');
      },
      flush: () => undefined,
    };
    const memory = new MemorySink();
    const service = new LoggerService({ minLevel: 'debug', sinks: [boom, memory] });
    service.createLogger('test').warn('still logged');
    expect(memory.entries()).toHaveLength(1);
    expect(service.recentEntries(10)).toHaveLength(1);
  });

  it('memory sink caps its ring buffer', () => {
    const sink = new MemorySink(3);
    const service = new LoggerService({ minLevel: 'debug', sinks: [sink] });
    const log = service.createLogger('cap');
    log.info('1');
    log.info('2');
    log.info('3');
    log.info('4');
    expect(sink.entries().map((e) => e.message)).toEqual(['2', '3', '4']);
    expect(() => new MemorySink(0)).toThrow();
  });

  it('console sink routes errors to console.error', () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const infoSpy = vi.spyOn(console, 'info').mockImplementation(() => undefined);
    const sink = new ConsoleSink();
    sink.write({
      id: 1,
      level: 'error',
      module: 'm',
      message: 'boom',
      details: null,
      timestamp: Date.now(),
    });
    sink.write({ id: 2, level: 'info', module: 'm', message: 'ok', details: null, timestamp: Date.now() });
    expect(errorSpy).toHaveBeenCalledOnce();
    expect(infoSpy).toHaveBeenCalledOnce();
    errorSpy.mockRestore();
    infoSpy.mockRestore();
  });

  it('exposes the shared logger factory', () => {
    const log = getLogger('shared');
    expect(log).toBeDefined();
    log.debug('filtered by default level');
  });

  it('supports dynamic level switching', () => {
    const service = new LoggerService();
    expect(service.getLevel()).toBe('info');
    service.setLevel('debug');
    service.createLogger('d').debug('now visible');
    expect(service.recentEntries(1)[0]?.message).toBe('now visible');
  });
});
