import { describe, expect, it } from 'vitest';
import { sha256Hex } from '../../src/library/sha256';

function hex(text: string): string {
  return sha256Hex(new TextEncoder().encode(text));
}

describe('sha256Hex', () => {
  it('coincide con los vectores de prueba FIPS 180-4', () => {
    expect(hex('')).toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
    expect(hex('abc')).toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    expect(hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq')).toBe(
      '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
    );
  });

  it('procesa correctamente bloques de mas de 64 bytes', () => {
    expect(hex('a'.repeat(64))).toBe('ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb');
    expect(hex('a'.repeat(1000))).toBe('41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3');
  });

  it('cambia con un solo bit y devuelve siempre 64 caracteres hexadecimales', () => {
    const first = new Uint8Array([1, 2, 3, 4]);
    const second = new Uint8Array([1, 2, 3, 5]);
    expect(sha256Hex(first)).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex(first)).not.toBe(sha256Hex(second));
    expect(sha256Hex(first)).toBe(sha256Hex(new Uint8Array([1, 2, 3, 4])));
  });
});
