const DB_NAME = "nsn_farms_erp_vault";
const STORE_NAME = "encrypted_store";
const VAULT_KEY = "erp_payload_v1";
const AUTO_BACKUP_KEY = "erp_latest_auto_backup";
const MANUAL_BACKUPS_KEY = "erp_manual_backups_list";
const PBKDF2_ITERATIONS = 250_000;

export interface EncryptedEnvelope {
  version: 1;
  kdf: "PBKDF2-SHA256";
  iterations: number;
  saltB64: string;
  ivB64: string;
  cipherB64: string;
  hint?: string;
  updatedAt: string;
}

export interface ManualBackupSnapshot {
  id: string;
  label: string;
  createdAt: string;
  envelope: EncryptedEnvelope;
}

function bytesToB64(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array,
  iterations = PBKDF2_ITERATIONS
): Promise<CryptoKey> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw",
    enc.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"]
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: salt.buffer as ArrayBuffer,
      iterations,
      hash: "SHA-256",
    },
    baseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
}

export async function encryptPayload(
  plaintext: string,
  passphrase: string,
  iterations = PBKDF2_ITERATIONS,
  hint?: string
): Promise<EncryptedEnvelope> {
  if (passphrase.length < 8) {
    throw new Error("Passphrase must be at least 8 characters.");
  }
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveAesKey(passphrase, salt, iterations);
  const enc = new TextEncoder();
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: iv.buffer as ArrayBuffer },
    key,
    enc.encode(plaintext)
  );
  return {
    version: 1,
    kdf: "PBKDF2-SHA256",
    iterations,
    saltB64: bytesToB64(salt),
    ivB64: bytesToB64(iv),
    cipherB64: bytesToB64(new Uint8Array(cipherBuffer)),
    ...(hint && hint.trim() ? { hint: hint.trim() } : {}),
    updatedAt: new Date().toISOString(),
  };
}

export async function decryptPayload(
  envelope: EncryptedEnvelope,
  passphrase: string
): Promise<string> {
  const salt = b64ToBytes(envelope.saltB64);
  const iv = b64ToBytes(envelope.ivB64);
  const cipherBytes = b64ToBytes(envelope.cipherB64);
  const key = await deriveAesKey(passphrase, salt, envelope.iterations || PBKDF2_ITERATIONS);
  const plainBuffer = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: iv.buffer as ArrayBuffer },
    key,
    cipherBytes.buffer as ArrayBuffer
  );
  return new TextDecoder().decode(plainBuffer);
}

function openVaultDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function idbGet<T>(key: string): Promise<T | null> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => resolve((req.result as T) || null);
    req.onerror = () => reject(req.error);
  });
}

async function idbPut<T>(key: string, value: T): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    store.put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("IndexedDB write was aborted."));
  });
}

async function idbDelete(key: string): Promise<void> {
  const db = await openVaultDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export async function hasEncryptedVault(): Promise<boolean> {
  const env = await loadEncryptedVault();
  return env !== null;
}

export async function loadEncryptedVault(): Promise<EncryptedEnvelope | null> {
  return idbGet<EncryptedEnvelope>(VAULT_KEY);
}

export async function saveEncryptedVault(envelope: EncryptedEnvelope): Promise<void> {
  await idbPut(VAULT_KEY, envelope);
  // Overwrite only the single latest automatic backup snapshot on every successful save
  await idbPut(AUTO_BACKUP_KEY, envelope);
}

export async function loadLatestAutoBackup(): Promise<EncryptedEnvelope | null> {
  return idbGet<EncryptedEnvelope>(AUTO_BACKUP_KEY);
}

export async function listManualBackups(): Promise<ManualBackupSnapshot[]> {
  return (await idbGet<ManualBackupSnapshot[]>(MANUAL_BACKUPS_KEY)) || [];
}

export async function saveManualBackupSnapshot(
  label: string,
  envelope: EncryptedEnvelope
): Promise<ManualBackupSnapshot[]> {
  const existing = await listManualBackups();
  const snap: ManualBackupSnapshot = {
    id: `mbak_${Date.now().toString(36)}_${crypto.getRandomValues(new Uint32Array(1))[0].toString(36)}`,
    label,
    createdAt: new Date().toISOString(),
    envelope,
  };
  const updated = [snap, ...existing];
  await idbPut(MANUAL_BACKUPS_KEY, updated);
  return updated;
}

export async function deleteManualBackupSnapshot(id: string): Promise<ManualBackupSnapshot[]> {
  const existing = await listManualBackups();
  const updated = existing.filter((s) => s.id !== id);
  await idbPut(MANUAL_BACKUPS_KEY, updated);
  return updated;
}

export async function wipeEncryptedVault(): Promise<void> {
  await idbDelete(VAULT_KEY);
}
