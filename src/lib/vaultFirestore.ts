import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import type {
  ApiKeyRecord,
  ApiScope,
  AuditLogEntry,
  CreateKeyInput,
  KeyEnvironment,
  KeyStatus,
} from '../types/apiKeys';
import { db, handleFirestoreError, OperationType } from './firebase';

export interface FirestoreApiKeyDoc {
  id: string;
  name: string;
  description: string;
  environment: KeyEnvironment;
  prefix: string;
  lastFour: string;
  keyHash: string;
  scopes: ApiScope[];
  rateLimitPerMin: number;
  ipAllowlist: string[];
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
  rotatedAt: string | null;
  revokedAt: string | null;
  rotationCount: number;
  requestCount: number;
  ownerUid: string;
  serverCreatedAt?: Timestamp;
  serverUpdatedAt?: Timestamp;
}

export interface ServerVerifierKeyRecord {
  id: string;
  name: string;
  environment: KeyEnvironment;
  prefix: string;
  lastFour: string;
  keyHash: string;
  scopes: ApiScope[];
  rateLimitPerMin: number;
  ipAllowlist: string[];
  expiresAt: string | null;
  revokedAt: string | null;
  requestCount: number;
}

function randomHex(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomBase64Url(byteLength: number): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function sha256Hex(value: string): Promise<string> {
  const data = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, '0')).join('');
}

export function computeKeyStatus(docData: {
  revokedAt: string | null;
  expiresAt: string | null;
}): KeyStatus {
  if (docData.revokedAt) return 'revoked';
  if (docData.expiresAt) {
    const expiresMs = new Date(docData.expiresAt).getTime();
    const now = Date.now();
    if (expiresMs <= now) return 'expired';
    if (expiresMs - now <= 14 * 24 * 60 * 60 * 1000) return 'expiring_soon';
  }
  return 'active';
}

function toPublicRecord(data: FirestoreApiKeyDoc): ApiKeyRecord {
  return {
    id: data.id,
    name: data.name,
    description: data.description,
    environment: data.environment,
    prefix: data.prefix,
    lastFour: data.lastFour,
    scopes: data.scopes,
    rateLimitPerMin: data.rateLimitPerMin,
    ipAllowlist: data.ipAllowlist,
    createdAt: data.createdAt,
    expiresAt: data.expiresAt,
    lastUsedAt: data.lastUsedAt,
    rotatedAt: data.rotatedAt,
    revokedAt: data.revokedAt,
    rotationCount: data.rotationCount,
    requestCount: data.requestCount,
    status: computeKeyStatus(data),
  };
}

export function toVerifierRecord(data: FirestoreApiKeyDoc): ServerVerifierKeyRecord {
  return {
    id: data.id,
    name: data.name,
    environment: data.environment,
    prefix: data.prefix,
    lastFour: data.lastFour,
    keyHash: data.keyHash,
    scopes: data.scopes,
    rateLimitPerMin: data.rateLimitPerMin,
    ipAllowlist: data.ipAllowlist,
    expiresAt: data.expiresAt,
    revokedAt: data.revokedAt,
    requestCount: data.requestCount,
  };
}

export function validateIpOrCidr(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  const ipv4Cidr =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(\/(3[0-2]|[12]?\d))?$/;
  const ipv6Simple = /^[0-9a-fA-F:]+(\/(12[0-8]|1[01]\d|\d?\d))?$/;
  return ipv4Cidr.test(trimmed) || (trimmed.includes(':') && ipv6Simple.test(trimmed));
}

async function generateKeyMaterial(environment: KeyEnvironment): Promise<{
  rawSecret: string;
  prefix: string;
  lastFour: string;
  keyHash: string;
}> {
  const envTag = environment === 'live' ? 'ks_live_' : 'ks_test_';
  const rawSecret = `${envTag}${randomBase64Url(28)}`;
  return {
    rawSecret,
    prefix: rawSecret.slice(0, 12),
    lastFour: rawSecret.slice(-4),
    keyHash: await sha256Hex(rawSecret),
  };
}

export async function writeAuditEvent(
  ownerUid: string,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp'>
): Promise<AuditLogEntry> {
  const id = `evt_${randomHex(6)}`;
  const timestamp = new Date().toISOString();
  const docRef = doc(db, 'auditLogs', id);

  const payload = {
    id,
    timestamp,
    event: entry.event,
    keyId: entry.keyId,
    keyName: entry.keyName.slice(0, 100),
    keyPrefix: entry.keyPrefix.slice(0, 40),
    actor: entry.actor.slice(0, 120),
    outcome: entry.outcome,
    statusCode: entry.statusCode,
    detail: entry.detail.slice(0, 240),
    ipAddress: entry.ipAddress.slice(0, 64),
    ownerUid,
    serverCreatedAt: serverTimestamp(),
  };

  try {
    await setDoc(docRef, payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `auditLogs/${id}`);
  }

  return {
    id,
    timestamp,
    ...entry,
  };
}

export async function loadVaultKeys(ownerUid: string): Promise<{
  publicKeys: ApiKeyRecord[];
  verifierKeys: ServerVerifierKeyRecord[];
  rawDocs: FirestoreApiKeyDoc[];
}> {
  const path = 'apiKeys';
  try {
    const q = query(
      collection(db, path),
      where('ownerUid', '==', ownerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    const rawDocs = snap.docs
      .map((d) => d.data() as FirestoreApiKeyDoc)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return {
      rawDocs,
      publicKeys: rawDocs.map(toPublicRecord),
      verifierKeys: rawDocs.map(toVerifierRecord),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function loadVaultAuditLogs(ownerUid: string): Promise<AuditLogEntry[]> {
  const path = 'auditLogs';
  try {
    const q = query(
      collection(db, path),
      where('ownerUid', '==', ownerUid),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => d.data() as AuditLogEntry)
      .sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function createFirestoreKey(
  ownerUid: string,
  actorEmail: string,
  input: CreateKeyInput
): Promise<{
  key: ApiKeyRecord;
  verifierRecord: ServerVerifierKeyRecord;
  rawSecret: string;
  auditEntry: AuditLogEntry;
}> {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80) {
    throw new Error('Key name must be between 2 and 80 characters.');
  }
  if (description.length > 200) {
    throw new Error('Description cannot exceed 200 characters.');
  }
  if (input.scopes.length < 1 || input.scopes.length > 6) {
    throw new Error('Select between 1 and 6 permission scopes.');
  }
  if (
    !Number.isInteger(input.rateLimitPerMin) ||
    input.rateLimitPerMin < 10 ||
    input.rateLimitPerMin > 100000
  ) {
    throw new Error('Rate limit must be an integer between 10 and 100,000 req/min.');
  }
  if (input.ipAllowlist.length > 25 || input.ipAllowlist.some((ip) => !validateIpOrCidr(ip))) {
    throw new Error('IP allowlist contains an invalid IPv4, IPv6, or CIDR address.');
  }

  const id = `key_${randomHex(6)}`;
  const material = await generateKeyMaterial(input.environment);
  const createdAt = new Date().toISOString();
  const expiresAt =
    input.expiresInDays !== null
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  const docData: FirestoreApiKeyDoc = {
    id,
    name,
    description,
    environment: input.environment,
    prefix: material.prefix,
    lastFour: material.lastFour,
    keyHash: material.keyHash,
    scopes: input.scopes,
    rateLimitPerMin: input.rateLimitPerMin,
    ipAllowlist: input.ipAllowlist,
    createdAt,
    expiresAt,
    lastUsedAt: null,
    rotatedAt: null,
    revokedAt: null,
    rotationCount: 0,
    requestCount: 0,
    ownerUid,
  };

  try {
    await setDoc(doc(db, 'apiKeys', id), {
      ...docData,
      serverCreatedAt: serverTimestamp(),
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `apiKeys/${id}`);
  }

  const auditEntry = await writeAuditEvent(ownerUid, {
    event: 'key.created',
    keyId: id,
    keyName: name,
    keyPrefix: `${material.prefix}...${material.lastFour}`,
    actor: actorEmail,
    outcome: 'success',
    statusCode: 201,
    detail: `Created ${input.environment} key with ${input.scopes.length} scope${input.scopes.length === 1 ? '' : 's'}`,
    ipAddress: 'browser-client',
  });

  return {
    key: toPublicRecord(docData),
    verifierRecord: toVerifierRecord(docData),
    rawSecret: material.rawSecret,
    auditEntry,
  };
}

export async function updateFirestoreKeyPolicy(
  ownerUid: string,
  actorEmail: string,
  existing: FirestoreApiKeyDoc,
  updates: {
    name: string;
    description: string;
    scopes: ApiScope[];
    rateLimitPerMin: number;
    ipAllowlist: string[];
  }
): Promise<{ updatedDoc: FirestoreApiKeyDoc; publicKey: ApiKeyRecord; auditEntry: AuditLogEntry }> {
  const name = updates.name.trim();
  const description = updates.description.trim();
  if (name.length < 2 || name.length > 80) {
    throw new Error('Key name must be between 2 and 80 characters.');
  }
  if (description.length > 200) {
    throw new Error('Description cannot exceed 200 characters.');
  }
  if (updates.scopes.length < 1 || updates.scopes.length > 6) {
    throw new Error('Select at least one permission scope.');
  }
  if (
    !Number.isInteger(updates.rateLimitPerMin) ||
    updates.rateLimitPerMin < 10 ||
    updates.rateLimitPerMin > 100000
  ) {
    throw new Error('Rate limit must be between 10 and 100,000 req/min.');
  }
  if (updates.ipAllowlist.length > 25 || updates.ipAllowlist.some((ip) => !validateIpOrCidr(ip))) {
    throw new Error('IP allowlist contains an invalid IPv4, IPv6, or CIDR address.');
  }

  try {
    await updateDoc(doc(db, 'apiKeys', existing.id), {
      name,
      description,
      scopes: updates.scopes,
      rateLimitPerMin: updates.rateLimitPerMin,
      ipAllowlist: updates.ipAllowlist,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `apiKeys/${existing.id}`);
  }

  const updatedDoc: FirestoreApiKeyDoc = {
    ...existing,
    name,
    description,
    scopes: updates.scopes,
    rateLimitPerMin: updates.rateLimitPerMin,
    ipAllowlist: updates.ipAllowlist,
  };

  const auditEntry = await writeAuditEvent(ownerUid, {
    event: 'key.updated',
    keyId: existing.id,
    keyName: name,
    keyPrefix: `${existing.prefix}...${existing.lastFour}`,
    actor: actorEmail,
    outcome: 'success',
    statusCode: 200,
    detail: 'Updated scopes, rate limit, or allowlist policy',
    ipAddress: 'browser-client',
  });

  return {
    updatedDoc,
    publicKey: toPublicRecord(updatedDoc),
    auditEntry,
  };
}

export async function rotateFirestoreKey(
  ownerUid: string,
  actorEmail: string,
  existing: FirestoreApiKeyDoc
): Promise<{
  updatedDoc: FirestoreApiKeyDoc;
  publicKey: ApiKeyRecord;
  rawSecret: string;
  auditEntry: AuditLogEntry;
}> {
  const material = await generateKeyMaterial(existing.environment);
  const rotatedAt = new Date().toISOString();
  const nextRotation = existing.rotationCount + 1;

  try {
    await updateDoc(doc(db, 'apiKeys', existing.id), {
      prefix: material.prefix,
      lastFour: material.lastFour,
      keyHash: material.keyHash,
      rotatedAt,
      rotationCount: nextRotation,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `apiKeys/${existing.id}`);
  }

  const updatedDoc: FirestoreApiKeyDoc = {
    ...existing,
    prefix: material.prefix,
    lastFour: material.lastFour,
    keyHash: material.keyHash,
    rotatedAt,
    rotationCount: nextRotation,
  };

  const auditEntry = await writeAuditEvent(ownerUid, {
    event: 'key.rotated',
    keyId: existing.id,
    keyName: existing.name,
    keyPrefix: `${material.prefix}...${material.lastFour}`,
    actor: actorEmail,
    outcome: 'success',
    statusCode: 200,
    detail: `Rotated signing credential (rotation #${nextRotation})`,
    ipAddress: 'browser-client',
  });

  return {
    updatedDoc,
    publicKey: toPublicRecord(updatedDoc),
    rawSecret: material.rawSecret,
    auditEntry,
  };
}

export async function revokeFirestoreKey(
  ownerUid: string,
  actorEmail: string,
  existing: FirestoreApiKeyDoc
): Promise<{ updatedDoc: FirestoreApiKeyDoc; publicKey: ApiKeyRecord; auditEntry: AuditLogEntry }> {
  const revokedAt = new Date().toISOString();

  try {
    await updateDoc(doc(db, 'apiKeys', existing.id), {
      revokedAt,
      serverUpdatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `apiKeys/${existing.id}`);
  }

  const updatedDoc: FirestoreApiKeyDoc = {
    ...existing,
    revokedAt,
  };

  const auditEntry = await writeAuditEvent(ownerUid, {
    event: 'key.revoked',
    keyId: existing.id,
    keyName: existing.name,
    keyPrefix: `${existing.prefix}...${existing.lastFour}`,
    actor: actorEmail,
    outcome: 'success',
    statusCode: 200,
    detail: 'Revoked key immediately; all future Bearer checks denied',
    ipAddress: 'browser-client',
  });

  return {
    updatedDoc,
    publicKey: toPublicRecord(updatedDoc),
    auditEntry,
  };
}

export async function deleteFirestoreKey(
  ownerUid: string,
  actorEmail: string,
  existing: FirestoreApiKeyDoc
): Promise<AuditLogEntry> {
  try {
    await deleteDoc(doc(db, 'apiKeys', existing.id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `apiKeys/${existing.id}`);
  }

  return writeAuditEvent(ownerUid, {
    event: 'key.deleted',
    keyId: existing.id,
    keyName: existing.name,
    keyPrefix: `${existing.prefix}...${existing.lastFour}`,
    actor: actorEmail,
    outcome: 'success',
    statusCode: 200,
    detail: 'Deleted revoked key metadata from Firestore vault',
    ipAddress: 'browser-client',
  });
}

export async function recordVerificationTelemetry(
  ownerUid: string,
  existing: FirestoreApiKeyDoc | undefined,
  auditPayload: Omit<AuditLogEntry, 'id' | 'timestamp'>,
  verifiedAt?: string
): Promise<{ updatedDoc?: FirestoreApiKeyDoc; auditEntry: AuditLogEntry }> {
  let updatedDoc: FirestoreApiKeyDoc | undefined;

  if (existing && verifiedAt && !existing.revokedAt) {
    const nextCount = existing.requestCount + 1;
    try {
      await updateDoc(doc(db, 'apiKeys', existing.id), {
        lastUsedAt: verifiedAt,
        requestCount: nextCount,
        serverUpdatedAt: serverTimestamp(),
      });
      updatedDoc = {
        ...existing,
        lastUsedAt: verifiedAt,
        requestCount: nextCount,
      };
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `apiKeys/${existing.id}`);
    }
  }

  const auditEntry = await writeAuditEvent(ownerUid, auditPayload);
  return { updatedDoc, auditEntry };
}

export async function syncVerifierIndexWithServer(
  idToken: string,
  verifierKeys: ServerVerifierKeyRecord[]
): Promise<void> {
  try {
    const res = await fetch('/api/keys/sync', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      body: JSON.stringify({ keys: verifierKeys }),
    });

    const contentType = res.headers.get('content-type') || '';
    if (res.status === 404 || res.status === 405 || !contentType.includes('application/json')) {
      return;
    }

    if (!res.ok) {
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      throw new Error(data.error || 'Failed to sync verification index with server.');
    }
  } catch (error) {
    if (error instanceof TypeError) {
      return;
    }
    throw error;
  }
}
