import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response } from 'express';

dotenv.config();

type KeyEnvironment = 'live' | 'test';
type KeyStatus = 'active' | 'expiring_soon' | 'expired' | 'revoked';
type ApiScope =
  | 'read:projects'
  | 'write:projects'
  | 'read:billing'
  | 'webhooks:manage'
  | 'keys:verify'
  | 'admin:keys';

interface StoredApiKey {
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
}

interface PublicApiKey {
  id: string;
  name: string;
  description: string;
  environment: KeyEnvironment;
  prefix: string;
  lastFour: string;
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
  status: KeyStatus;
}

interface AuditLogEntry {
  id: string;
  timestamp: string;
  event:
    | 'key.created'
    | 'key.updated'
    | 'key.rotated'
    | 'key.revoked'
    | 'key.deleted'
    | 'auth.verified'
    | 'auth.rejected';
  keyId: string | null;
  keyName: string;
  keyPrefix: string;
  actor: string;
  outcome: 'success' | 'denied';
  statusCode: number;
  detail: string;
  ipAddress: string;
}

interface VaultStore {
  keys: StoredApiKey[];
  auditLogs: AuditLogEntry[];
}

const ALLOWED_SCOPES: ReadonlySet<ApiScope> = new Set([
  'read:projects',
  'write:projects',
  'read:billing',
  'webhooks:manage',
  'keys:verify',
  'admin:keys',
]);

const DATA_DIR = path.resolve(process.cwd(), 'data');
const STORE_PATH = path.resolve(DATA_DIR, 'keysmith-store.json');

if (!STORE_PATH.startsWith(DATA_DIR + path.sep)) {
  throw new Error('Invalid store path configuration');
}

const rateLimitWindows = new Map<string, number[]>();

function hashSecret(secret: string): string {
  return crypto.createHash('sha256').update(secret, 'utf8').digest('hex');
}

function generateKeyMaterial(environment: KeyEnvironment): {
  rawSecret: string;
  prefix: string;
  lastFour: string;
  keyHash: string;
} {
  const envTag = environment === 'live' ? 'ks_live_' : 'ks_test_';
  const token = crypto.randomBytes(28).toString('base64url');
  const rawSecret = `${envTag}${token}`;
  return {
    rawSecret,
    prefix: rawSecret.slice(0, 12),
    lastFour: rawSecret.slice(-4),
    keyHash: hashSecret(rawSecret),
  };
}

function computeStatus(key: StoredApiKey): KeyStatus {
  if (key.revokedAt) {
    return 'revoked';
  }
  if (key.expiresAt) {
    const expiresMs = new Date(key.expiresAt).getTime();
    const now = Date.now();
    if (expiresMs <= now) {
      return 'expired';
    }
    const fourteenDaysMs = 14 * 24 * 60 * 60 * 1000;
    if (expiresMs - now <= fourteenDaysMs) {
      return 'expiring_soon';
    }
  }
  return 'active';
}

function toPublicKey(key: StoredApiKey): PublicApiKey {
  return {
    id: key.id,
    name: key.name,
    description: key.description,
    environment: key.environment,
    prefix: key.prefix,
    lastFour: key.lastFour,
    scopes: key.scopes,
    rateLimitPerMin: key.rateLimitPerMin,
    ipAllowlist: key.ipAllowlist,
    createdAt: key.createdAt,
    expiresAt: key.expiresAt,
    lastUsedAt: key.lastUsedAt,
    rotatedAt: key.rotatedAt,
    revokedAt: key.revokedAt,
    rotationCount: key.rotationCount,
    requestCount: key.requestCount,
    status: computeStatus(key),
  };
}

function createInitialStore(): VaultStore {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const prodMaterial = generateKeyMaterial('live');
  const stagingMaterial = generateKeyMaterial('test');
  const legacyMaterial = generateKeyMaterial('live');
  const expiringMaterial = generateKeyMaterial('live');

  const keys: StoredApiKey[] = [
    {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: 'Production Checkout Gateway',
      description: 'Primary server-to-server credential for payment intent verification.',
      environment: 'live',
      prefix: prodMaterial.prefix,
      lastFour: prodMaterial.lastFour,
      keyHash: prodMaterial.keyHash,
      scopes: ['read:projects', 'read:billing', 'keys:verify'],
      rateLimitPerMin: 2500,
      ipAllowlist: ['34.120.44.0/24', '35.192.10.18'],
      createdAt: new Date(now - 42 * dayMs).toISOString(),
      expiresAt: new Date(now + 138 * dayMs).toISOString(),
      lastUsedAt: new Date(now - 18 * 60 * 1000).toISOString(),
      rotatedAt: new Date(now - 12 * dayMs).toISOString(),
      revokedAt: null,
      rotationCount: 1,
      requestCount: 148920,
    },
    {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: 'Staging CI Deployment Worker',
      description: 'Automated integration pipeline for preview builds and webhook checks.',
      environment: 'test',
      prefix: stagingMaterial.prefix,
      lastFour: stagingMaterial.lastFour,
      keyHash: stagingMaterial.keyHash,
      scopes: ['read:projects', 'write:projects', 'webhooks:manage', 'keys:verify'],
      rateLimitPerMin: 600,
      ipAllowlist: [],
      createdAt: new Date(now - 19 * dayMs).toISOString(),
      expiresAt: new Date(now + 71 * dayMs).toISOString(),
      lastUsedAt: new Date(now - 3 * 60 * 60 * 1000).toISOString(),
      rotatedAt: null,
      revokedAt: null,
      rotationCount: 0,
      requestCount: 18412,
    },
    {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: 'Billing Ledger Sync',
      description: 'Nightly invoice reconciliation job scheduled for rotation.',
      environment: 'live',
      prefix: expiringMaterial.prefix,
      lastFour: expiringMaterial.lastFour,
      keyHash: expiringMaterial.keyHash,
      scopes: ['read:billing', 'keys:verify'],
      rateLimitPerMin: 300,
      ipAllowlist: ['198.51.100.14'],
      createdAt: new Date(now - 81 * dayMs).toISOString(),
      expiresAt: new Date(now + 9 * dayMs).toISOString(),
      lastUsedAt: new Date(now - 9 * 60 * 60 * 1000).toISOString(),
      rotatedAt: null,
      revokedAt: null,
      rotationCount: 0,
      requestCount: 6410,
    },
    {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: 'Legacy Analytics Exporter',
      description: 'Decommissioned after migrating telemetry export to v2 pipeline.',
      environment: 'live',
      prefix: legacyMaterial.prefix,
      lastFour: legacyMaterial.lastFour,
      keyHash: legacyMaterial.keyHash,
      scopes: ['read:projects'],
      rateLimitPerMin: 500,
      ipAllowlist: [],
      createdAt: new Date(now - 120 * dayMs).toISOString(),
      expiresAt: new Date(now - 15 * dayMs).toISOString(),
      lastUsedAt: new Date(now - 34 * dayMs).toISOString(),
      rotatedAt: null,
      revokedAt: new Date(now - 33 * dayMs).toISOString(),
      rotationCount: 0,
      requestCount: 91204,
    },
  ];

  const auditLogs: AuditLogEntry[] = [
    {
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: new Date(now - 18 * 60 * 1000).toISOString(),
      event: 'auth.verified',
      keyId: keys[0].id,
      keyName: keys[0].name,
      keyPrefix: `${keys[0].prefix}...${keys[0].lastFour}`,
      actor: 'api-gateway',
      outcome: 'success',
      statusCode: 200,
      detail: 'Verified scope read:billing',
      ipAddress: '35.192.10.18',
    },
    {
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: new Date(now - 12 * dayMs).toISOString(),
      event: 'key.rotated',
      keyId: keys[0].id,
      keyName: keys[0].name,
      keyPrefix: `${keys[0].prefix}...${keys[0].lastFour}`,
      actor: 'AdliAbi30@gmail.com',
      outcome: 'success',
      statusCode: 200,
      detail: 'Rotated signing credential (rotation #1)',
      ipAddress: '127.0.0.1',
    },
    {
      id: `evt_${crypto.randomBytes(6).toString('hex')}`,
      timestamp: new Date(now - 33 * dayMs).toISOString(),
      event: 'key.revoked',
      keyId: keys[3].id,
      keyName: keys[3].name,
      keyPrefix: `${keys[3].prefix}...${keys[3].lastFour}`,
      actor: 'AdliAbi30@gmail.com',
      outcome: 'success',
      statusCode: 200,
      detail: 'Key revoked permanently by workspace owner',
      ipAddress: '127.0.0.1',
    },
  ];

  return { keys, auditLogs };
}

function loadStore(): VaultStore {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  if (!fs.existsSync(STORE_PATH)) {
    const initial = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(initial, null, 2), 'utf8');
    return initial;
  }
  try {
    const raw = fs.readFileSync(STORE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as VaultStore;
    if (!Array.isArray(parsed.keys) || !Array.isArray(parsed.auditLogs)) {
      throw new Error('Malformed store');
    }
    return parsed;
  } catch {
    const fallback = createInitialStore();
    fs.writeFileSync(STORE_PATH, JSON.stringify(fallback, null, 2), 'utf8');
    return fallback;
  }
}

let store: VaultStore = loadStore();

function persistStore(): void {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
  fs.writeFileSync(STORE_PATH, JSON.stringify(store, null, 2), 'utf8');
}

function appendAuditLog(entry: Omit<AuditLogEntry, 'id' | 'timestamp'>): void {
  store.auditLogs.unshift({
    id: `evt_${crypto.randomBytes(6).toString('hex')}`,
    timestamp: new Date().toISOString(),
    ...entry,
  });
  if (store.auditLogs.length > 250) {
    store.auditLogs = store.auditLogs.slice(0, 250);
  }
}

function validateIpOrCidr(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64) return false;
  const ipv4Cidr =
    /^(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(\.(25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}(\/(3[0-2]|[12]?\d))?$/;
  const ipv6Simple = /^[0-9a-fA-F:]+(\/(12[0-8]|1[01]\d|\d?\d))?$/;
  return ipv4Cidr.test(trimmed) || (trimmed.includes(':') && ipv6Simple.test(trimmed));
}

function ipv4ToInt(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    const num = Number(part);
    if (!Number.isInteger(num) || num < 0 || num > 255) return null;
    result = (result << 8) | num;
  }
  return result >>> 0;
}

function isIpAllowed(clientIp: string, allowlist: string[]): boolean {
  if (allowlist.length === 0) return true;
  const normalizedIp = clientIp.replace(/^::ffff:/, '').trim();

  for (const entry of allowlist) {
    const rule = entry.trim();
    if (rule === normalizedIp) return true;
    if (rule.includes('/') && !rule.includes(':')) {
      const [baseIp, prefixStr] = rule.split('/');
      const prefix = Number(prefixStr);
      const clientInt = ipv4ToInt(normalizedIp);
      const baseInt = ipv4ToInt(baseIp);
      if (clientInt !== null && baseInt !== null && Number.isInteger(prefix) && prefix >= 0 && prefix <= 32) {
        const mask = prefix === 0 ? 0 : (~0 << (32 - prefix)) >>> 0;
        if ((clientInt & mask) === (baseInt & mask)) {
          return true;
        }
      }
    }
  }
  return false;
}

function sanitizeScopes(rawScopes: unknown): ApiScope[] | null {
  if (!Array.isArray(rawScopes) || rawScopes.length === 0) {
    return null;
  }
  const unique: ApiScope[] = [];
  for (const item of rawScopes) {
    if (typeof item !== 'string' || !ALLOWED_SCOPES.has(item as ApiScope)) {
      return null;
    }
    if (!unique.includes(item as ApiScope)) {
      unique.push(item as ApiScope);
    }
  }
  return unique;
}

function sanitizeAllowlist(rawList: unknown): string[] | null {
  if (rawList === undefined || rawList === null) return [];
  if (!Array.isArray(rawList) || rawList.length > 25) return null;
  const cleaned: string[] = [];
  for (const item of rawList) {
    if (typeof item !== 'string') return null;
    const trimmed = item.trim();
    if (!trimmed) continue;
    if (!validateIpOrCidr(trimmed)) return null;
    if (!cleaned.includes(trimmed)) {
      cleaned.push(trimmed);
    }
  }
  return cleaned;
}

function getClientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.length > 0) {
    return forwarded.split(',')[0].trim();
  }
  return req.ip || '127.0.0.1';
}

function checkRateLimit(keyId: string, limitPerMin: number): { allowed: boolean; remaining: number; resetSeconds: number } {
  const now = Date.now();
  const windowStart = now - 60_000;
  const timestamps = (rateLimitWindows.get(keyId) || []).filter((ts) => ts > windowStart);

  if (timestamps.length >= limitPerMin) {
    const oldest = timestamps[0];
    const resetSeconds = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
    rateLimitWindows.set(keyId, timestamps);
    return { allowed: false, remaining: 0, resetSeconds };
  }

  timestamps.push(now);
  rateLimitWindows.set(keyId, timestamps);
  const oldest = timestamps[0];
  const resetSeconds = Math.max(1, Math.ceil((oldest + 60_000 - now) / 1000));
  return {
    allowed: true,
    remaining: Math.max(0, limitPerMin - timestamps.length),
    resetSeconds,
  };
}

async function startServer(): Promise<void> {
  const app = express();
  app.set('trust proxy', true);
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ status: 'ok', keyCount: store.keys.length });
  });

  app.get('/api/keys', (_req: Request, res: Response) => {
    const keys = store.keys
      .map(toPublicKey)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    res.json({ keys });
  });

  app.post('/api/keys', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    const rawName = typeof body.name === 'string' ? body.name.trim() : '';
    const rawDesc = typeof body.description === 'string' ? body.description.trim() : '';
    const environment = body.environment;
    const expiresInDays = body.expiresInDays;
    const rateLimitRaw = body.rateLimitPerMin;

    if (rawName.length < 2 || rawName.length > 80) {
      res.status(400).json({ error: 'Key name must be between 2 and 80 characters.' });
      return;
    }

    if (rawDesc.length > 200) {
      res.status(400).json({ error: 'Description cannot exceed 200 characters.' });
      return;
    }

    if (environment !== 'live' && environment !== 'test') {
      res.status(400).json({ error: 'Environment must be either live or test.' });
      return;
    }

    const scopes = sanitizeScopes(body.scopes);
    if (!scopes) {
      res.status(400).json({ error: 'Select at least one valid API scope.' });
      return;
    }

    const ipAllowlist = sanitizeAllowlist(body.ipAllowlist);
    if (ipAllowlist === null) {
      res.status(400).json({ error: 'IP allowlist contains an invalid IPv4, IPv6, or CIDR address.' });
      return;
    }

    const rateLimitPerMin =
      typeof rateLimitRaw === 'number' && Number.isInteger(rateLimitRaw) && rateLimitRaw >= 10 && rateLimitRaw <= 100000
        ? rateLimitRaw
        : 1000;

    let expiresAt: string | null = null;
    if (expiresInDays !== null && expiresInDays !== undefined) {
      if (typeof expiresInDays !== 'number' || !Number.isInteger(expiresInDays) || expiresInDays < 1 || expiresInDays > 3650) {
        res.status(400).json({ error: 'Expiration must be between 1 and 3650 days, or null.' });
        return;
      }
      expiresAt = new Date(Date.now() + expiresInDays * 24 * 60 * 60 * 1000).toISOString();
    }

    const material = generateKeyMaterial(environment);
    const createdAt = new Date().toISOString();

    const newRecord: StoredApiKey = {
      id: `key_${crypto.randomBytes(6).toString('hex')}`,
      name: rawName,
      description: rawDesc,
      environment,
      prefix: material.prefix,
      lastFour: material.lastFour,
      keyHash: material.keyHash,
      scopes,
      rateLimitPerMin,
      ipAllowlist,
      createdAt,
      expiresAt,
      lastUsedAt: null,
      rotatedAt: null,
      revokedAt: null,
      rotationCount: 0,
      requestCount: 0,
    };

    store.keys.unshift(newRecord);
    appendAuditLog({
      event: 'key.created',
      keyId: newRecord.id,
      keyName: newRecord.name,
      keyPrefix: `${newRecord.prefix}...${newRecord.lastFour}`,
      actor: 'AdliAbi30@gmail.com',
      outcome: 'success',
      statusCode: 201,
      detail: `Created ${environment} key with ${scopes.length} scope${scopes.length === 1 ? '' : 's'}`,
      ipAddress: getClientIp(req),
    });
    persistStore();

    res.status(201).json({
      key: toPublicKey(newRecord),
      rawSecret: material.rawSecret,
    });
  });

  app.patch('/api/keys/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const record = store.keys.find((k) => k.id === id);
    if (!record) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    if (record.revokedAt) {
      res.status(400).json({ error: 'Revoked keys cannot be modified.' });
      return;
    }

    const body = req.body as Record<string, unknown>;

    if (body.name !== undefined) {
      if (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > 80) {
        res.status(400).json({ error: 'Key name must be between 2 and 80 characters.' });
        return;
      }
      record.name = body.name.trim();
    }

    if (body.description !== undefined) {
      if (typeof body.description !== 'string' || body.description.trim().length > 200) {
        res.status(400).json({ error: 'Description cannot exceed 200 characters.' });
        return;
      }
      record.description = body.description.trim();
    }

    if (body.scopes !== undefined) {
      const scopes = sanitizeScopes(body.scopes);
      if (!scopes) {
        res.status(400).json({ error: 'Select at least one valid API scope.' });
        return;
      }
      record.scopes = scopes;
    }

    if (body.rateLimitPerMin !== undefined) {
      if (
        typeof body.rateLimitPerMin !== 'number' ||
        !Number.isInteger(body.rateLimitPerMin) ||
        body.rateLimitPerMin < 10 ||
        body.rateLimitPerMin > 100000
      ) {
        res.status(400).json({ error: 'Rate limit must be an integer between 10 and 100,000 req/min.' });
        return;
      }
      record.rateLimitPerMin = body.rateLimitPerMin;
    }

    if (body.ipAllowlist !== undefined) {
      const ipAllowlist = sanitizeAllowlist(body.ipAllowlist);
      if (ipAllowlist === null) {
        res.status(400).json({ error: 'IP allowlist contains an invalid IPv4, IPv6, or CIDR address.' });
        return;
      }
      record.ipAllowlist = ipAllowlist;
    }

    appendAuditLog({
      event: 'key.updated',
      keyId: record.id,
      keyName: record.name,
      keyPrefix: `${record.prefix}...${record.lastFour}`,
      actor: 'AdliAbi30@gmail.com',
      outcome: 'success',
      statusCode: 200,
      detail: 'Updated scopes, rate limit, or allowlist policy',
      ipAddress: getClientIp(req),
    });
    persistStore();

    res.json({ key: toPublicKey(record) });
  });

  app.post('/api/keys/:id/rotate', (req: Request, res: Response) => {
    const id = req.params.id;
    const record = store.keys.find((k) => k.id === id);
    if (!record) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    if (record.revokedAt) {
      res.status(400).json({ error: 'Cannot rotate a revoked key. Create a new key instead.' });
      return;
    }

    const material = generateKeyMaterial(record.environment);
    record.prefix = material.prefix;
    record.lastFour = material.lastFour;
    record.keyHash = material.keyHash;
    record.rotatedAt = new Date().toISOString();
    record.rotationCount += 1;

    appendAuditLog({
      event: 'key.rotated',
      keyId: record.id,
      keyName: record.name,
      keyPrefix: `${record.prefix}...${record.lastFour}`,
      actor: 'AdliAbi30@gmail.com',
      outcome: 'success',
      statusCode: 200,
      detail: `Rotated signing credential (rotation #${record.rotationCount})`,
      ipAddress: getClientIp(req),
    });
    persistStore();

    res.json({
      key: toPublicKey(record),
      rawSecret: material.rawSecret,
    });
  });

  app.post('/api/keys/:id/revoke', (req: Request, res: Response) => {
    const id = req.params.id;
    const record = store.keys.find((k) => k.id === id);
    if (!record) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    if (record.revokedAt) {
      res.json({ key: toPublicKey(record) });
      return;
    }

    record.revokedAt = new Date().toISOString();
    appendAuditLog({
      event: 'key.revoked',
      keyId: record.id,
      keyName: record.name,
      keyPrefix: `${record.prefix}...${record.lastFour}`,
      actor: 'AdliAbi30@gmail.com',
      outcome: 'success',
      statusCode: 200,
      detail: 'Revoked key immediately; all future Bearer checks denied',
      ipAddress: getClientIp(req),
    });
    persistStore();

    res.json({ key: toPublicKey(record) });
  });

  app.delete('/api/keys/:id', (req: Request, res: Response) => {
    const id = req.params.id;
    const idx = store.keys.findIndex((k) => k.id === id);
    if (idx === -1) {
      res.status(404).json({ error: 'API key not found.' });
      return;
    }

    const record = store.keys[idx];
    const status = computeStatus(record);
    if (status === 'active' || status === 'expiring_soon') {
      res.status(400).json({ error: 'Revoke an active API key before permanently deleting it.' });
      return;
    }

    store.keys.splice(idx, 1);
    appendAuditLog({
      event: 'key.deleted',
      keyId: record.id,
      keyName: record.name,
      keyPrefix: `${record.prefix}...${record.lastFour}`,
      actor: 'AdliAbi30@gmail.com',
      outcome: 'success',
      statusCode: 200,
      detail: 'Deleted revoked/expired key metadata from vault',
      ipAddress: getClientIp(req),
    });
    persistStore();

    res.json({ deleted: true, id });
  });

  app.get('/api/audit-logs', (_req: Request, res: Response) => {
    res.json({ logs: store.auditLogs.slice(0, 100) });
  });

  app.post('/api/v1/verify', (req: Request, res: Response) => {
    const start = performance.now();
    const authHeader = req.headers.authorization;
    const body = (req.body || {}) as Record<string, unknown>;
    const requiredScope = typeof body.requiredScope === 'string' ? body.requiredScope.trim() : '';
    const simulatedIpRaw = typeof body.simulatedIp === 'string' ? body.simulatedIp.trim() : '';
    const callerIp = simulatedIpRaw && validateIpOrCidr(simulatedIpRaw) ? simulatedIpRaw : getClientIp(req);

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      appendAuditLog({
        event: 'auth.rejected',
        keyId: null,
        keyName: 'Missing Bearer Token',
        keyPrefix: 'none',
        actor: 'api-verifier',
        outcome: 'denied',
        statusCode: 401,
        detail: 'Missing or malformed Authorization: Bearer header',
        ipAddress: callerIp,
      });
      persistStore();
      res.status(401).json({
        valid: false,
        code: 'missing_bearer_token',
        error: 'Provide an Authorization: Bearer <api_key> header.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const token = authHeader.slice(7).trim();
    if (!token || token.length > 256) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      res.status(401).json({
        valid: false,
        code: 'malformed_token',
        error: 'API key format is invalid.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const candidateBuf = Buffer.from(hashSecret(token), 'hex');
    let matched: StoredApiKey | undefined;

    for (const candidate of store.keys) {
      const storedBuf = Buffer.from(candidate.keyHash, 'hex');
      if (storedBuf.length === candidateBuf.length && crypto.timingSafeEqual(storedBuf, candidateBuf)) {
        matched = candidate;
      }
    }

    if (!matched) {
      const safePrefix = token.length >= 12 ? `${token.slice(0, 12)}...` : 'unknown';
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      appendAuditLog({
        event: 'auth.rejected',
        keyId: null,
        keyName: 'Unrecognized Credential',
        keyPrefix: safePrefix,
        actor: 'api-verifier',
        outcome: 'denied',
        statusCode: 401,
        detail: 'Token hash did not match any credential in vault',
        ipAddress: callerIp,
      });
      persistStore();
      res.status(401).json({
        valid: false,
        code: 'invalid_key',
        error: 'API key is invalid or does not exist.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const keyPrefix = `${matched.prefix}...${matched.lastFour}`;

    if (matched.revokedAt) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      appendAuditLog({
        event: 'auth.rejected',
        keyId: matched.id,
        keyName: matched.name,
        keyPrefix,
        actor: 'api-verifier',
        outcome: 'denied',
        statusCode: 401,
        detail: 'Attempted verification with revoked key',
        ipAddress: callerIp,
      });
      persistStore();
      res.status(401).json({
        valid: false,
        code: 'key_revoked',
        error: 'This API key has been revoked.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    if (matched.expiresAt && new Date(matched.expiresAt).getTime() <= Date.now()) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      appendAuditLog({
        event: 'auth.rejected',
        keyId: matched.id,
        keyName: matched.name,
        keyPrefix,
        actor: 'api-verifier',
        outcome: 'denied',
        statusCode: 401,
        detail: 'Attempted verification with expired key',
        ipAddress: callerIp,
      });
      persistStore();
      res.status(401).json({
        valid: false,
        code: 'key_expired',
        error: 'This API key has expired.',
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    if (!isIpAllowed(callerIp, matched.ipAllowlist)) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      appendAuditLog({
        event: 'auth.rejected',
        keyId: matched.id,
        keyName: matched.name,
        keyPrefix,
        actor: 'api-verifier',
        outcome: 'denied',
        statusCode: 403,
        detail: `Client IP ${callerIp} is outside key allowlist`,
        ipAddress: callerIp,
      });
      persistStore();
      res.status(403).json({
        valid: false,
        code: 'ip_not_allowed',
        error: `IP address ${callerIp} is not permitted by this key's allowlist.`,
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    if (
      requiredScope &&
      ALLOWED_SCOPES.has(requiredScope as ApiScope) &&
      !matched.scopes.includes(requiredScope as ApiScope) &&
      !matched.scopes.includes('admin:keys')
    ) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      appendAuditLog({
        event: 'auth.rejected',
        keyId: matched.id,
        keyName: matched.name,
        keyPrefix,
        actor: 'api-verifier',
        outcome: 'denied',
        statusCode: 403,
        detail: `Missing required scope ${requiredScope}`,
        ipAddress: callerIp,
      });
      persistStore();
      res.status(403).json({
        valid: false,
        code: 'insufficient_scope',
        error: `Key lacks required scope "${requiredScope}".`,
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const rate = checkRateLimit(matched.id, matched.rateLimitPerMin);
    if (!rate.allowed) {
      const latencyMs = Math.round((performance.now() - start) * 100) / 100;
      appendAuditLog({
        event: 'auth.rejected',
        keyId: matched.id,
        keyName: matched.name,
        keyPrefix,
        actor: 'api-verifier',
        outcome: 'denied',
        statusCode: 429,
        detail: `Rate limit exceeded (${matched.rateLimitPerMin}/min)`,
        ipAddress: callerIp,
      });
      persistStore();
      res.status(429).json({
        valid: false,
        code: 'rate_limit_exceeded',
        error: `Rate limit of ${matched.rateLimitPerMin} requests/min exceeded.`,
        rateLimit: {
          limit: matched.rateLimitPerMin,
          remaining: 0,
          resetSeconds: rate.resetSeconds,
        },
        latencyMs,
        verifiedAt: new Date().toISOString(),
      });
      return;
    }

    const verifiedAt = new Date().toISOString();
    matched.lastUsedAt = verifiedAt;
    matched.requestCount += 1;

    appendAuditLog({
      event: 'auth.verified',
      keyId: matched.id,
      keyName: matched.name,
      keyPrefix,
      actor: 'api-verifier',
      outcome: 'success',
      statusCode: 200,
      detail: requiredScope ? `Verified scope ${requiredScope}` : 'Verified active credential',
      ipAddress: callerIp,
    });
    persistStore();

    const latencyMs = Math.round((performance.now() - start) * 100) / 100;
    res.json({
      valid: true,
      keyId: matched.id,
      name: matched.name,
      environment: matched.environment,
      scopes: matched.scopes,
      rateLimit: {
        limit: matched.rateLimitPerMin,
        remaining: rate.remaining,
        resetSeconds: rate.resetSeconds,
      },
      latencyMs,
      verifiedAt,
    });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.resolve(distDir, 'index.html'));
    });
  }

  const port = Number(process.env.PORT || 3000);
  app.listen(port, '0.0.0.0', () => {
    console.log(`ABI-KeyGen server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ABI-KeyGen server:', err);
  process.exit(1);
});
