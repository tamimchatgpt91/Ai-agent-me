import crypto from 'crypto';
import fs from 'fs';
import { KEYS_STORE_PATH, ensureDataDirs } from './config.ts';

// Master AES-256-GCM key: loaded from environment, or generated securely in memory for this session.
const envKeyHex = (process.env.CONFIG_ENCRYPTION_KEY || '').trim();
const MASTER_KEY: Buffer =
  /^[0-9a-fA-F]{64}$/.test(envKeyHex)
    ? Buffer.from(envKeyHex, 'hex')
    : crypto.randomBytes(32);

export interface StoredEncryptedSecret {
  iv: string;
  tag: string;
  ciphertext: string;
  hint: string;
  baseUrl?: string;
  selectedModel?: string;
  enabled: boolean;
  updatedAt: string;
}

type KeyStoreShape = Record<string, Record<string, StoredEncryptedSecret>>;

function loadStore(): KeyStoreShape {
  ensureDataDirs();
  if (!fs.existsSync(KEYS_STORE_PATH)) return {};
  try {
    const raw = fs.readFileSync(KEYS_STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function saveStore(store: KeyStoreShape): void {
  ensureDataDirs();
  fs.writeFileSync(KEYS_STORE_PATH, JSON.stringify(store, null, 2), { mode: 0o600 });
}

export function maskSecret(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 8) return '****';
  return `${trimmed.slice(0, 4)}...${trimmed.slice(-4)}`;
}

export function encryptSecret(plaintext: string): { iv: string; tag: string; ciphertext: string } {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', MASTER_KEY, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return {
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    ciphertext: encrypted.toString('base64'),
  };
}

export function decryptSecret(entry: { iv: string; tag: string; ciphertext: string }): string | null {
  try {
    const decipher = crypto.createDecipheriv(
      'aes-256-gcm',
      MASTER_KEY,
      Buffer.from(entry.iv, 'base64')
    );
    decipher.setAuthTag(Buffer.from(entry.tag, 'base64'));
    const decrypted = Buffer.concat([
      decipher.update(Buffer.from(entry.ciphertext, 'base64')),
      decipher.final(),
    ]);
    return decrypted.toString('utf8');
  } catch {
    return null;
  }
}

export function setUserProviderKey(
  userId: string,
  providerId: string,
  apiKey: string | undefined,
  options: { baseUrl?: string; selectedModel?: string; enabled?: boolean }
): StoredEncryptedSecret {
  const store = loadStore();
  if (!store[userId]) store[userId] = {};
  const existing = store[userId][providerId];

  const enc =
    apiKey && apiKey.trim().length > 0
      ? encryptSecret(apiKey.trim())
      : existing
        ? { iv: existing.iv, tag: existing.tag, ciphertext: existing.ciphertext }
        : { iv: '', tag: '', ciphertext: '' };

  const record: StoredEncryptedSecret = {
    iv: enc.iv,
    tag: enc.tag,
    ciphertext: enc.ciphertext,
    hint:
      apiKey && apiKey.trim().length > 0
        ? maskSecret(apiKey.trim())
        : existing?.hint || '',
    baseUrl: options.baseUrl ?? existing?.baseUrl,
    selectedModel: options.selectedModel ?? existing?.selectedModel,
    enabled: options.enabled ?? existing?.enabled ?? Boolean(enc.ciphertext),
    updatedAt: new Date().toISOString(),
  };

  store[userId][providerId] = record;
  saveStore(store);
  return record;
}

export function getUserProviderSecret(
  userId: string,
  providerId: string
): { apiKey: string | null; baseUrl?: string; selectedModel?: string; hint?: string; enabled: boolean } {
  const store = loadStore();
  const entry = store[userId]?.[providerId];
  if (!entry) {
    return { apiKey: null, enabled: false };
  }
  const decrypted = entry.ciphertext ? decryptSecret(entry) : null;
  return {
    apiKey: decrypted,
    baseUrl: entry.baseUrl,
    selectedModel: entry.selectedModel,
    hint: entry.hint,
    enabled: entry.enabled,
  };
}

export function listUserProviderMeta(userId: string): Record<
  string,
  { configured: boolean; hint: string; baseUrl?: string; selectedModel?: string; enabled: boolean; updatedAt?: string }
> {
  const store = loadStore();
  const userEntries = store[userId] || {};
  const out: Record<
    string,
    { configured: boolean; hint: string; baseUrl?: string; selectedModel?: string; enabled: boolean; updatedAt?: string }
  > = {};
  for (const [providerId, entry] of Object.entries(userEntries)) {
    const canDecrypt = Boolean(entry.ciphertext && decryptSecret(entry));
    out[providerId] = {
      configured: canDecrypt,
      hint: canDecrypt ? entry.hint : '',
      baseUrl: entry.baseUrl,
      selectedModel: entry.selectedModel,
      enabled: entry.enabled && canDecrypt,
      updatedAt: entry.updatedAt,
    };
  }
  return out;
}

export function removeUserProviderKey(userId: string, providerId: string): void {
  const store = loadStore();
  if (store[userId] && store[userId][providerId]) {
    delete store[userId][providerId];
    saveStore(store);
  }
}

export function purgeUserSecrets(userId: string): void {
  const store = loadStore();
  if (store[userId]) {
    delete store[userId];
    saveStore(store);
  }
}
