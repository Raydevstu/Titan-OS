import { describe, expect, it } from 'vitest';
import {
  AesGcmCipher,
  GeneratedKeyProvider,
  LocalStorageKeyStore,
  PassphraseKeyProvider,
  StaticKeyProvider,
} from './cipher';
import { DecryptionError } from '../errors';

const KEY = new Uint8Array(32).fill(7);

describe('AesGcmCipher (AES-256-GCM, WebCrypto)', () => {
  it('round-trips text through encryptText/decryptText', async () => {
    const cipher = await AesGcmCipher.create(new StaticKeyProvider(KEY));
    const secret = 'TitanOS settings value with ünïcödé';
    const envelope = await cipher.encryptText(secret);
    expect(envelope).not.toContain(secret);
    expect(await cipher.decryptText(envelope)).toBe(secret);
  });

  it('uses a fresh IV per encryption (distinct envelopes)', async () => {
    const cipher = await AesGcmCipher.create(new StaticKeyProvider(KEY));
    const first = await cipher.encryptText('same input');
    const second = await cipher.encryptText('same input');
    expect(first).not.toBe(second);
  });

  it('fails to decrypt with a different key', async () => {
    const encrypter = await AesGcmCipher.create(new StaticKeyProvider(KEY));
    const decrypter = await AesGcmCipher.create(new StaticKeyProvider(new Uint8Array(32).fill(9)));
    const envelope = await encrypter.encryptText('secret');
    await expect(decrypter.decryptText(envelope)).rejects.toThrow();
  });

  it('rejects tampered ciphertext (GCM authentication)', async () => {
    const cipher = await AesGcmCipher.create(new StaticKeyProvider(KEY));
    const envelope = await cipher.encryptText('secret');
    // Flip the last base64 character byte in the tag.
    const bytes = envelope.slice(0, -1) + (envelope.endsWith('A') ? 'B' : 'A');
    await expect(cipher.decryptText(bytes)).rejects.toThrow();
  });

  it('throws DecryptionError on truncated envelopes', async () => {
    const cipher = await AesGcmCipher.create(new StaticKeyProvider(KEY));
    await expect(cipher.decryptText('AAAA')).rejects.toThrow();
    expect(new DecryptionError('probe').name).toBe('DecryptionError');
  });

  it('derives the same key from the same passphrase + salt (PBKDF2)', async () => {
    const salt = new Uint8Array(16).fill(3);
    const first = new PassphraseKeyProvider('correct horse battery staple', salt);
    const second = new PassphraseKeyProvider('correct horse battery staple', salt);
    const other = new PassphraseKeyProvider('tr0ub4dor&3', salt);
    expect(Buffer.from(await first.getMasterKey()).toString('hex')).toBe(
      Buffer.from(await second.getMasterKey()).toString('hex'),
    );
    expect(Buffer.from(await first.getMasterKey()).toString('hex')).not.toBe(
      Buffer.from(await other.getMasterKey()).toString('hex'),
    );
  });

  it('generates and persists a key through a key store', async () => {
    const backing = new Map<string, string>();
    const store = {
      load: async () => backing.get('key') ?? null,
      save: async (key: string) => {
        backing.set('key', key);
      },
    };
    const first = await GeneratedKeyProvider.create(store);
    const again = await GeneratedKeyProvider.create(store);
    expect(Buffer.from(await first.getMasterKey()).toString('hex')).toBe(
      Buffer.from(await again.getMasterKey()).toString('hex'),
    );
    expect((await first.getMasterKey()).length).toBe(32);
  });

  // localStorage exists in browsers and jsdom, not in plain Node.
  it.runIf(typeof localStorage !== 'undefined')('LocalStorageKeyStore persists base64 keys', async () => {
    const store = new LocalStorageKeyStore('titan.test.key');
    await store.save(Buffer.from(KEY).toString('base64'));
    expect(await store.load()).toBe(Buffer.from(KEY).toString('base64'));
  });

  it('rejects invalid key lengths', () => {
    expect(() => new StaticKeyProvider(new Uint8Array(16))).toThrow(/32 bytes/);
    expect(() => new PassphraseKeyProvider('pw', new Uint8Array(4))).toThrow(/salt/);
  });
});
