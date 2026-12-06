/**
 * Encryption at rest for sensitive columns (004-Database-Spec section 12,
 * 007 section 39): settings values, and later memories / AI
 * conversations / credentials.
 *
 * Method: AES-256-GCM through the Web Crypto API (available in Node,
 * browsers and Tauri webviews). Random 256-bit master keys come from a
 * CipherKeyProvider; passphrases are stretched with PBKDF2-SHA512.
 * Desktop file-level SQLCipher encryption is implemented by the Rust
 * database-core crate (bundled-sqlcipher); this layer keeps the
 * column-level envelope identical across runtimes.
 */

/** Provides the 256-bit master key for column encryption. */
export interface CipherKeyProvider {
  getMasterKey(): Promise<Uint8Array>;
}

/** Fixed key provider for tests and explicit deployments. */
export class StaticKeyProvider implements CipherKeyProvider {
  constructor(private readonly key: Uint8Array) {
    if (key.length !== 32) {
      throw new Error('StaticKeyProvider requires exactly 32 bytes (AES-256)');
    }
  }

  async getMasterKey(): Promise<Uint8Array> {
    return new Uint8Array(this.key);
  }

  /** Parse a base64-encoded 32-byte key. */
  static fromBase64(base64: string): StaticKeyProvider {
    return new StaticKeyProvider(decodeBase64(base64));
  }
}

/** Store contract for generated keys (kept outside the database image). */
export interface CipherKeyStore {
  load(): Promise<string | null>;
  save(key: string): Promise<void>;
}

/** Generates a random key once and persists it (local-first operation). */
export class GeneratedKeyProvider implements CipherKeyProvider {
  private constructor(private readonly key: Uint8Array) {}

  static async create(store: CipherKeyStore): Promise<GeneratedKeyProvider> {
    const stored = await store.load();
    if (stored) {
      return new GeneratedKeyProvider(decodeBase64(stored));
    }
    const key = new Uint8Array(32);
    crypto.getRandomValues(key);
    await store.save(encodeBase64(key));
    return new GeneratedKeyProvider(key);
  }

  async getMasterKey(): Promise<Uint8Array> {
    return new Uint8Array(this.key);
  }
}

/**
 * Stretches a user passphrase into a 256-bit key with PBKDF2-SHA512.
 * The salt is supplied by the caller and must be persisted alongside
 * the deployment (never inside the encrypted database).
 */
export class PassphraseKeyProvider implements CipherKeyProvider {
  private derived: Promise<Uint8Array> | null = null;

  constructor(
    private readonly passphrase: string,
    private readonly salt: Uint8Array,
    private readonly iterations = 210_000,
  ) {
    if (salt.length < 8) {
      throw new Error('PassphraseKeyProvider requires at least 8 salt bytes');
    }
  }

  async getMasterKey(): Promise<Uint8Array> {
    this.derived ??= deriveKey(this.passphrase, this.salt, this.iterations);
    return new Uint8Array(await this.derived);
  }
}

/** localStorage-backed key store for browser runtimes. */
export class LocalStorageKeyStore implements CipherKeyStore {
  constructor(private readonly storageKey = 'titan.db.key') {}

  async load(): Promise<string | null> {
    try {
      return localStorage.getItem(this.storageKey);
    } catch {
      return null;
    }
  }

  async save(key: string): Promise<void> {
    localStorage.setItem(this.storageKey, key);
  }
}

const CIPHER_ALGORITHM = 'AES-GCM';
const IV_BYTES = 12;
const PBKDF2_HASH = 'SHA-512';

/**
 * AES-256-GCM column cipher. Envelope format (base64):
 *   iv (12 bytes) || ciphertext || tag (16 bytes, appended by GCM)
 */
export class AesGcmCipher {
  private constructor(private readonly key: CryptoKey) {}

  static async create(provider: CipherKeyProvider): Promise<AesGcmCipher> {
    const masterKey = await provider.getMasterKey();
    if (masterKey.length !== 32) {
      throw new Error('AesGcmCipher requires a 256-bit master key');
    }
    // Copy into a dedicated ArrayBuffer-backed view for WebCrypto.
    const keyBytes = new Uint8Array(32);
    keyBytes.set(masterKey);
    const key = await crypto.subtle.importKey('raw', keyBytes, { name: CIPHER_ALGORITHM }, false, [
      'encrypt',
      'decrypt',
    ]);
    return new AesGcmCipher(key);
  }

  async encryptText(plaintext: string): Promise<string> {
    const iv = new Uint8Array(IV_BYTES);
    crypto.getRandomValues(iv);
    const ciphertext = await crypto.subtle.encrypt(
      { name: CIPHER_ALGORITHM, iv },
      this.key,
      new TextEncoder().encode(plaintext),
    );
    const envelope = new Uint8Array(iv.length + ciphertext.byteLength);
    envelope.set(iv, 0);
    envelope.set(new Uint8Array(ciphertext), iv.length);
    return encodeBase64(envelope);
  }

  async decryptText(envelope: string): Promise<string> {
    const raw = decodeBase64(envelope);
    if (raw.length <= IV_BYTES) {
      throw new Error('encrypted value envelope is truncated');
    }
    const iv = new Uint8Array(raw.slice(0, IV_BYTES));
    const ciphertext = new Uint8Array(raw.slice(IV_BYTES));
    const plaintext = await crypto.subtle.decrypt(
      { name: CIPHER_ALGORITHM, iv },
      this.key,
      ciphertext,
    );
    return new TextDecoder().decode(plaintext);
  }

  /** Human-readable description recorded in system_metadata. */
  static get description(): string {
    return 'AES-256-GCM (WebCrypto), 96-bit random IV, PBKDF2-SHA512 for passphrases';
  }
}

async function deriveKey(
  passphrase: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const saltBytes = new Uint8Array(salt);
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    { name: 'PBKDF2' },
    false,
    ['deriveBits'],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: PBKDF2_HASH, salt: saltBytes, iterations },
    material,
    256,
  );
  return new Uint8Array(bits);
}

function encodeBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 1) {
    binary += String.fromCharCode(bytes[index]!);
  }
  return btoa(binary);
}

function decodeBase64(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}
