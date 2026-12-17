import { describe, expect, it, vi } from 'vitest';
import { Emitter } from '../../src/shared/emitter';

type TestEvents = {
  ping: number;
  message: { text: string };
};

describe('Emitter tipado', () => {
  it('entrega el payload a los suscriptores', () => {
    const emitter = new Emitter<TestEvents>();
    const listener = vi.fn();
    emitter.on('ping', listener);
    emitter.emit('ping', 7);
    expect(listener).toHaveBeenCalledWith(7);
  });

  it('permite cancelar la suscripcion', () => {
    const emitter = new Emitter<TestEvents>();
    const listener = vi.fn();
    const unsubscribe = emitter.on('message', listener);
    emitter.emit('message', { text: 'hola' });
    unsubscribe();
    emitter.emit('message', { text: 'otra' });
    expect(listener).toHaveBeenCalledTimes(1);
  });

  it('once se ejecuta una sola vez', () => {
    const emitter = new Emitter<TestEvents>();
    const listener = vi.fn();
    emitter.once('ping', listener);
    emitter.emit('ping', 1);
    emitter.emit('ping', 2);
    expect(listener).toHaveBeenCalledTimes(1);
    expect(listener).toHaveBeenCalledWith(1);
  });

  it('clear elimina todos los oyentes', () => {
    const emitter = new Emitter<TestEvents>();
    const listener = vi.fn();
    emitter.on('ping', listener);
    emitter.clear();
    emitter.emit('ping', 3);
    expect(listener).not.toHaveBeenCalled();
  });

  it('no falla si no hay oyentes', () => {
    const emitter = new Emitter<TestEvents>();
    expect(() => emitter.emit('ping', 1)).not.toThrow();
  });
});
