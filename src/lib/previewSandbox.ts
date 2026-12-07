import type {
  ApiKeyRecord,
  ApiScope,
  AuditLogEntry,
  CreateKeyInput,
  KeyEnvironment,
  VerifyKeyResult,
} from '../types/apiKeys';
import { computeKeyStatus, validateIpOrCidr } from './vaultFirestore';

export const USER_ALLOWED_SCOPES: ApiScope[] = [
  'read:projects',
  'write:projects',
  'webhooks:manage',
  'keys:verify',
];

export const USER_MAX_RATE_LIMIT = 5000;

export interface UserPortalSnapshot {
  keys: ApiKeyRecord[];
  logs: AuditLogEntry[];
  hashes: Record<string, string>;
}

function getUserStorageKey(uid?: string | null): string {
  return `abi_keygen_user_portal_v1:${uid || 'guest'}`;
}

export function loadUserPortalState(uid?: string | null): UserPortalSnapshot {
  if (typeof window !== 'undefined') {
    try {
      const raw = window.localStorage.getItem(getUserStorageKey(uid));
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<UserPortalSnapshot>;
        if (Array.isArray(parsed.keys) && Array.isArray(parsed.logs) && parsed.hashes && typeof parsed.hashes === 'object') {
          return {
            keys: parsed.keys.map((k) => ({
              ...k,
              status: computeKeyStatus({ revokedAt: k.revokedAt, expiresAt: k.expiresAt }),
            })),
            logs: parsed.logs,
            hashes: parsed.hashes,
          };
        }
      }
    } catch {
      // Fallback to initial user starter state
    }
  }
  const starter = createInitialUserState();
  return { ...starter, hashes: {} };
}

export function saveUserPortalState(snapshot: UserPortalSnapshot, uid?: string | null): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getUserStorageKey(uid), JSON.stringify(snapshot));
  } catch {
    // Ignore storage quota errors
  }
}

export function resetUserPortalState(uid?: string | null): UserPortalSnapshot {
  const starter = createInitialUserState();
  const snapshot: UserPortalSnapshot = { ...starter, hashes: {} };
  saveUserPortalState(snapshot, uid);
  return snapshot;
}

export function createInitialUserState(): {
  keys: ApiKeyRecord[];
  logs: AuditLogEntry[];
} {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const keys: ApiKeyRecord[] = [
    {
      id: 'user_key_dev_01',
      name: 'Personal Web Client',
      description: 'API key pribadi untuk integrasi frontend dan pengujian endpoint.',
      environment: 'test',
      prefix: 'ks_test_6rT3',
      lastFour: 'p4M8',
      scopes: ['read:projects', 'keys:verify'],
      rateLimitPerMin: 600,
      ipAllowlist: [],
      createdAt: new Date(now - 7 * dayMs).toISOString(),
      expiresAt: new Date(now + 83 * dayMs).toISOString(),
      lastUsedAt: new Date(now - 25 * 60 * 1000).toISOString(),
      rotatedAt: null,
      revokedAt: null,
      rotationCount: 0,
      requestCount: 1248,
      status: 'active',
    },
    {
      id: 'user_key_hook_02',
      name: 'Webhook Listener App',
      description: 'Kunci untuk menerima event webhook di environment pengembangan.',
      environment: 'test',
      prefix: 'ks_test_9wK2',
      lastFour: 'v7N1',
      scopes: ['read:projects', 'webhooks:manage', 'keys:verify'],
      rateLimitPerMin: 1200,
      ipAllowlist: [],
      createdAt: new Date(now - 21 * dayMs).toISOString(),
      expiresAt: new Date(now + 11 * dayMs).toISOString(),
      lastUsedAt: new Date(now - 5 * 60 * 60 * 1000).toISOString(),
      rotatedAt: new Date(now - 4 * dayMs).toISOString(),
      revokedAt: null,
      rotationCount: 1,
      requestCount: 4920,
      status: 'expiring_soon',
    },
  ];

  const logs: AuditLogEntry[] = [
    {
      id: 'user_evt_01',
      timestamp: new Date(now - 25 * 60 * 1000).toISOString(),
      event: 'auth.verified',
      keyId: keys[0].id,
      keyName: keys[0].name,
      keyPrefix: `${keys[0].prefix}...${keys[0].lastFour}`,
      actor: 'user-portal',
      outcome: 'success',
      statusCode: 200,
      detail: 'Verified scope read:projects',
      ipAddress: 'browser-client',
    },
    {
      id: 'user_evt_02',
      timestamp: new Date(now - 4 * dayMs).toISOString(),
      event: 'key.rotated',
      keyId: keys[1].id,
      keyName: keys[1].name,
      keyPrefix: `${keys[1].prefix}...${keys[1].lastFour}`,
      actor: 'user-portal',
      outcome: 'success',
      statusCode: 200,
      detail: 'Rotated personal API credential (rotation #1)',
      ipAddress: 'browser-client',
    },
  ];

  return { keys, logs };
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

export function createInitialPreviewState(): {
  keys: ApiKeyRecord[];
  logs: AuditLogEntry[];
} {
  const now = Date.now();
  const dayMs = 24 * 60 * 60 * 1000;

  const keys: ApiKeyRecord[] = [
    {
      id: 'preview_key_prod_01',
      name: 'Production Checkout Gateway',
      description: 'Primary server-to-server credential for payment intent verification.',
      environment: 'live',
      prefix: 'ks_live_7kX9',
      lastFour: 'a9Q2',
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
      status: 'active',
    },
    {
      id: 'preview_key_test_02',
      name: 'Staging CI Deployment Worker',
      description: 'Automated integration pipeline for preview builds and webhook checks.',
      environment: 'test',
      prefix: 'ks_test_4mP8',
      lastFour: 'c3L7',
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
      status: 'active',
    },
    {
      id: 'preview_key_exp_03',
      name: 'Billing Ledger Sync',
      description: 'Nightly invoice reconciliation job scheduled for rotation.',
      environment: 'live',
      prefix: 'ks_live_2nV5',
      lastFour: 'f8R1',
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
      status: 'expiring_soon',
    },
    {
      id: 'preview_key_rev_04',
      name: 'Legacy Analytics Exporter',
      description: 'Decommissioned after migrating telemetry export to v2 pipeline.',
      environment: 'live',
      prefix: 'ks_live_9qW1',
      lastFour: 'd4Z6',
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
      status: 'revoked',
    },
  ];

  const logs: AuditLogEntry[] = [
    {
      id: 'preview_evt_01',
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
      id: 'preview_evt_02',
      timestamp: new Date(now - 12 * dayMs).toISOString(),
      event: 'key.rotated',
      keyId: keys[0].id,
      keyName: keys[0].name,
      keyPrefix: `${keys[0].prefix}...${keys[0].lastFour}`,
      actor: 'preview-admin',
      outcome: 'success',
      statusCode: 200,
      detail: 'Rotated signing credential (rotation #1)',
      ipAddress: '127.0.0.1',
    },
    {
      id: 'preview_evt_03',
      timestamp: new Date(now - 33 * dayMs).toISOString(),
      event: 'key.revoked',
      keyId: keys[3].id,
      keyName: keys[3].name,
      keyPrefix: `${keys[3].prefix}...${keys[3].lastFour}`,
      actor: 'preview-admin',
      outcome: 'success',
      statusCode: 200,
      detail: 'Key revoked permanently in preview vault',
      ipAddress: '127.0.0.1',
    },
  ];

  return { keys, logs };
}

export async function generatePreviewKeyMaterial(environment: KeyEnvironment): Promise<{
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

export async function createPreviewKey(input: CreateKeyInput): Promise<{
  key: ApiKeyRecord;
  rawSecret: string;
  keyHash: string;
  auditEntry: AuditLogEntry;
}> {
  const name = input.name.trim();
  const description = input.description.trim();
  if (name.length < 2 || name.length > 80) {
    throw new Error('Key name must be between 2 and 80 characters.');
  }
  if (input.scopes.length < 1 || input.scopes.length > 6) {
    throw new Error('Select at least one permission scope.');
  }
  if (input.ipAllowlist.some((ip) => !validateIpOrCidr(ip))) {
    throw new Error('IP allowlist contains an invalid IPv4, IPv6, or CIDR address.');
  }

  const id = `preview_key_${randomHex(5)}`;
  const material = await generatePreviewKeyMaterial(input.environment);
  const createdAt = new Date().toISOString();
  const expiresAt =
    input.expiresInDays !== null
      ? new Date(Date.now() + input.expiresInDays * 24 * 60 * 60 * 1000).toISOString()
      : null;

  const key: ApiKeyRecord = {
    id,
    name,
    description,
    environment: input.environment,
    prefix: material.prefix,
    lastFour: material.lastFour,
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
    status: computeKeyStatus({ revokedAt: null, expiresAt }),
  };

  const auditEntry: AuditLogEntry = {
    id: `preview_evt_${randomHex(5)}`,
    timestamp: createdAt,
    event: 'key.created',
    keyId: id,
    keyName: name,
    keyPrefix: `${material.prefix}...${material.lastFour}`,
    actor: 'preview-session',
    outcome: 'success',
    statusCode: 201,
    detail: `Created ${input.environment} preview key with ${input.scopes.length} scope${input.scopes.length === 1 ? '' : 's'}`,
    ipAddress: 'local-preview',
  };

  return {
    key,
    rawSecret: material.rawSecret,
    keyHash: material.keyHash,
    auditEntry,
  };
}

export async function verifyPreviewToken(
  token: string,
  keys: ApiKeyRecord[],
  hashMap: Record<string, string>,
  requiredScope: string,
  simulatedIp: string
): Promise<VerifyKeyResult> {
  const start = performance.now();
  const trimmed = token.trim();
  const verifiedAt = new Date().toISOString();

  if (!trimmed) {
    return {
      valid: false,
      statusCode: 401,
      latencyMs: Math.round((performance.now() - start) * 100) / 100,
      code: 'missing_bearer_token',
      error: 'Provide an API key generated in this preview session.',
      verifiedAt,
    };
  }

  const candidateHash = await sha256Hex(trimmed);
  const matched = keys.find((k) => hashMap[k.id] === candidateHash);
  const latencyMs = Math.round((performance.now() - start) * 100) / 100;

  if (!matched) {
    return {
      valid: false,
      statusCode: 401,
      latencyMs,
      code: 'invalid_key',
      error: 'Key not found in current preview session. Generate a key with "Buat Kunci Baru" first.',
      verifiedAt,
    };
  }

  if (matched.status === 'revoked') {
    return {
      valid: false,
      statusCode: 401,
      latencyMs,
      code: 'key_revoked',
      keyId: matched.id,
      name: matched.name,
      error: 'This API key has been revoked.',
      verifiedAt,
    };
  }

  if (matched.status === 'expired') {
    return {
      valid: false,
      statusCode: 401,
      latencyMs,
      code: 'key_expired',
      keyId: matched.id,
      name: matched.name,
      error: 'This API key has expired.',
      verifiedAt,
    };
  }

  if (matched.ipAllowlist.length > 0 && simulatedIp && !matched.ipAllowlist.includes(simulatedIp)) {
    return {
      valid: false,
      statusCode: 403,
      latencyMs,
      code: 'ip_not_allowed',
      keyId: matched.id,
      name: matched.name,
      error: `IP address ${simulatedIp} is not permitted by this key's allowlist.`,
      verifiedAt,
    };
  }

  if (
    requiredScope &&
    !matched.scopes.includes(requiredScope as ApiScope) &&
    !matched.scopes.includes('admin:keys')
  ) {
    return {
      valid: false,
      statusCode: 403,
      latencyMs,
      code: 'insufficient_scope',
      keyId: matched.id,
      name: matched.name,
      error: `Key lacks required scope "${requiredScope}".`,
      verifiedAt,
    };
  }

  return {
    valid: true,
    statusCode: 200,
    latencyMs,
    keyId: matched.id,
    name: matched.name,
    environment: matched.environment,
    scopes: matched.scopes,
    rateLimit: {
      limit: matched.rateLimitPerMin,
      remaining: Math.max(0, matched.rateLimitPerMin - 1),
      resetSeconds: 60,
    },
    verifiedAt,
  };
}
